import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { type PageQuery, pageArgs } from '../common/pagination.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  MilestoneConfirmRequest,
  MilestoneCreateRequest,
  MilestonePatchRequest,
} from './milestone.dto.js';

type Db = Prisma.TransactionClient;

const MILESTONE_SELECT = {
  id: true,
  teamId: true,
  name: true,
  description: true,
  deadlineAt: true,
  status: true,
  confirmedAt: true,
  confirmedByUserId: true,
  version: true,
} as const;

type MilestoneRow = Prisma.MilestoneGetPayload<{
  select: typeof MILESTONE_SELECT;
}>;

interface TaskCounts {
  doneTaskCount: number;
  totalTaskCount: number;
}

/**
 * Milestone thuộc module task (CWRM-11 Architecture mục 2). Quyền đã kiểm ở guard (M-07);
 * READY và số task được tính khi đọc, chỉ OPEN/COMPLETED được lưu (ERD).
 */
@Injectable()
export class MilestoneService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** M-06: sắp theo deadlineAt tăng dần rồi theo id. */
  async list(teamId: string, query: PageQuery) {
    const where = { teamId };
    const [total, rows] = await Promise.all([
      this.prisma.milestone.count({ where }),
      this.prisma.milestone.findMany({
        where,
        select: MILESTONE_SELECT,
        orderBy: [{ deadlineAt: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    const counts = await countTasks(
      this.prisma,
      rows.map((row) => row.id),
    );
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map((row) => formatMilestone(row, counts.get(row.id))),
    };
  }

  create(teamId: string, actorUserId: string, input: MilestoneCreateRequest) {
    return this.prisma.$transaction(async (tx) => {
      const now = this.clock.now();
      const row = await tx.milestone.create({
        data: {
          teamId,
          name: input.name,
          description: input.description || null,
          deadlineAt: new Date(input.deadlineAt),
          createdAt: now,
          updatedAt: now,
        },
        select: MILESTONE_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'MILESTONE',
        objectId: row.id,
        action: 'MILESTONE_CREATED',
        after: auditView(row),
        at: now,
      });
      return formatMilestone(row, undefined);
    });
  }

  /** Thứ tự kiểm: expectedVersion (409), trạng thái (COMPLETED không sửa, M-03), rồi no-op (M-08). */
  update(
    milestoneId: string,
    actorUserId: string,
    input: MilestonePatchRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockMilestone(tx, milestoneId);
      if (current.version !== input.expectedVersion) {
        throw versionConflict(current.version);
      }
      if (current.status === 'COMPLETED') {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          'Milestone đã COMPLETED nên không sửa được.',
          { currentStatus: 'COMPLETED' },
        );
      }
      const next = {
        name: input.name,
        description:
          input.description === undefined
            ? current.description
            : input.description || null,
        deadlineAt: new Date(input.deadlineAt),
      };
      const before = auditView(current);
      const changed = (['name', 'description', 'deadlineAt'] as const).filter(
        (field) =>
          field === 'deadlineAt'
            ? next.deadlineAt.getTime() !== current.deadlineAt.getTime()
            : next[field] !== current[field],
      );
      if (changed.length === 0) {
        return formatMilestone(current, await countOne(tx, milestoneId));
      }

      const now = this.clock.now();
      const updated = await tx.milestone.update({
        where: { id: milestoneId },
        data: { ...next, version: { increment: 1 }, updatedAt: now },
        select: MILESTONE_SELECT,
      });
      const after = auditView(updated);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'MILESTONE',
        objectId: milestoneId,
        action: 'MILESTONE_UPDATED',
        before: { ...pick(before, changed), version: current.version },
        after: { ...pick(after, changed), version: updated.version },
        at: now,
      });
      return formatMilestone(updated, await countOne(tx, milestoneId));
    });
  }

  /**
   * M-04: chỉ xác nhận khi READY (có task và mọi task DONE). Khóa milestone FOR UPDATE (chặn task mới được gán vào,
   * vì TaskService khóa milestone FOR SHARE) và khóa các task đang thuộc milestone FOR SHARE (chặn gỡ task hay đổi
   * status giữa lúc đếm và lúc ghi).
   */
  confirm(
    milestoneId: string,
    actorUserId: string,
    input: MilestoneConfirmRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await lockMilestone(tx, milestoneId);
      if (current.version !== input.expectedVersion) {
        throw versionConflict(current.version);
      }
      const counts = await countLockedTasks(tx, milestoneId);
      const status = derivedStatus(current, counts);
      if (status !== 'READY') {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          status === 'COMPLETED'
            ? 'Milestone đã được xác nhận hoàn thành.'
            : 'Chỉ xác nhận được milestone READY: có ít nhất một task và mọi task đều DONE.',
          { currentStatus: status, ...counts },
        );
      }
      const now = this.clock.now();
      const updated = await tx.milestone.update({
        where: { id: milestoneId },
        data: {
          status: 'COMPLETED',
          confirmedAt: now,
          confirmedByUserId: actorUserId,
          version: { increment: 1 },
          updatedAt: now,
        },
        select: MILESTONE_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'MILESTONE',
        objectId: milestoneId,
        action: 'MILESTONE_COMPLETED',
        before: { status: 'READY', version: current.version },
        after: {
          status: 'COMPLETED',
          confirmedAt: now.toISOString(),
          confirmedByUserId: actorUserId,
          ...counts,
          version: updated.version,
        },
        at: now,
      });
      return formatMilestone(updated, counts);
    });
  }
}

async function lockMilestone(tx: Db, milestoneId: string) {
  await tx.$queryRaw`SELECT id FROM milestones WHERE id = ${milestoneId}::uuid FOR UPDATE`;
  return tx.milestone.findUniqueOrThrow({
    where: { id: milestoneId },
    select: MILESTONE_SELECT,
  });
}

async function countLockedTasks(
  tx: Db,
  milestoneId: string,
): Promise<TaskCounts> {
  const rows = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status::text AS status FROM tasks WHERE milestone_id = ${milestoneId}::uuid FOR SHARE`;
  return {
    doneTaskCount: rows.filter((row) => row.status === 'DONE').length,
    totalTaskCount: rows.length,
  };
}

async function countTasks(
  db: Db,
  milestoneIds: string[],
): Promise<Map<string, TaskCounts>> {
  if (milestoneIds.length === 0) return new Map();
  const groups = await db.task.groupBy({
    by: ['milestoneId', 'status'],
    where: { milestoneId: { in: milestoneIds } },
    _count: { _all: true },
  });
  const result = new Map<string, TaskCounts>();
  for (const group of groups) {
    const counts = result.get(group.milestoneId!) ?? {
      doneTaskCount: 0,
      totalTaskCount: 0,
    };
    counts.totalTaskCount += group._count._all;
    if (group.status === 'DONE') counts.doneTaskCount += group._count._all;
    result.set(group.milestoneId!, counts);
  }
  return result;
}

async function countOne(db: Db, milestoneId: string): Promise<TaskCounts> {
  return (
    (await countTasks(db, [milestoneId])).get(milestoneId) ?? {
      doneTaskCount: 0,
      totalTaskCount: 0,
    }
  );
}

/** M-05: COMPLETED đã lưu thì giữ nguyên; OPEN thành READY khi có task và mọi task DONE. */
function derivedStatus(
  row: MilestoneRow,
  counts: TaskCounts,
): 'OPEN' | 'READY' | 'COMPLETED' {
  if (row.status === 'COMPLETED') return 'COMPLETED';
  return counts.totalTaskCount > 0 &&
    counts.doneTaskCount === counts.totalTaskCount
    ? 'READY'
    : 'OPEN';
}

function auditView(row: MilestoneRow) {
  return {
    teamId: row.teamId,
    name: row.name,
    description: row.description,
    deadlineAt: row.deadlineAt.toISOString(),
    status: row.status,
    version: row.version,
  };
}

function pick(view: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.map((field) => [field, view[field]]));
}

export function formatMilestone(
  row: MilestoneRow,
  counts: TaskCounts | undefined,
) {
  const taskCounts = counts ?? { doneTaskCount: 0, totalTaskCount: 0 };
  return {
    id: row.id,
    teamId: row.teamId,
    name: row.name,
    description: row.description,
    deadlineAt: row.deadlineAt.toISOString(),
    status: derivedStatus(row, taskCounts),
    ...taskCounts,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    confirmedByUserId: row.confirmedByUserId,
    version: row.version,
  };
}
