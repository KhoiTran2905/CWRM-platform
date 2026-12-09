import { createHash, randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import {
  pageArgs,
  type Page,
  type PageQuery,
} from '../common/pagination.dto.js';
import { APP_ENV } from '../config/app-config.module.js';
import type { AppEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reconcileAlerts } from './risk-alerts.js';
import { loadWorkspaceRisk, type WorkspaceRisk } from './risk-input.loader.js';
import {
  redactEvidence,
  redactGapSubject,
  type RiskViewer,
} from './risk-redaction.js';
import { evaluateRisk, RiskInputError } from './risk.engine.js';
import type { RiskEngineResult } from './risk.types.js';

export type TriggerSource = 'EVENT' | 'HOURLY' | 'MANUAL';
export type EvaluationError = 'RISK_INPUT_INVALID' | 'RISK_EVALUATION_FAILED';

/** NQ05: snapshot mới sẵn sàng ≤5 giây sau commit; vòng kiểm fingerprint 2 giây để còn dư cho thời gian đánh giá. */
const EVENT_POLL_MS = 2_000;
/** Timer HOURLY ≤60 phút, giờ server UTC. */
const HOURLY_MS = 60 * 60_000;

export const SNAPSHOT_SELECT = {
  id: true,
  taskId: true,
  riskLevel: true,
  baseLevel: true,
  evaluationCoverage: true,
  evaluatedAt: true,
  ruleVersion: true,
  triggeredRules: true,
  inputFingerprint: true,
  triggerSource: true,
  evidence: {
    select: {
      evidenceKey: true,
      groupKey: true,
      source: true,
      ruleId: true,
      field: true,
      value: true,
      unit: true,
    },
  },
  gaps: {
    select: {
      ruleId: true,
      horizonAt: true,
      subjectUserId: true,
      reasonCode: true,
      message: true,
    },
    orderBy: [{ horizonAt: 'asc' }, { reasonCode: 'asc' }],
  },
} satisfies Prisma.RiskSnapshotSelect;
export type SnapshotRow = Prisma.RiskSnapshotGetPayload<{
  select: typeof SNAPSHOT_SELECT;
}>;

const LATEST_ORDER = [
  { evaluatedAt: 'desc' },
  { createdAt: 'desc' },
] satisfies Prisma.RiskSnapshotOrderByWithRelationInput[];

export function evaluationErrorOf(error: unknown): EvaluationError {
  return error instanceof RiskInputError
    ? 'RISK_INPUT_INVALID'
    : 'RISK_EVALUATION_FAILED';
}

/** Kết quả đánh giá so sánh được với snapshot đã lưu; giá trị phụ thuộc giờ (remainingHours...) không nằm trong khóa. */
function outcomeKey(value: {
  riskLevel: string;
  baseLevel: string;
  evaluationCoverage: string;
  triggeredRules: readonly string[];
  gaps: readonly {
    ruleId: string;
    horizonAt: string | null;
    subjectUserId: string | null;
    reasonCode: string;
  }[];
}) {
  return JSON.stringify([
    value.riskLevel,
    value.baseLevel,
    value.evaluationCoverage,
    [...value.triggeredRules].sort(),
    value.gaps
      .map((g) => [g.ruleId, g.horizonAt, g.subjectUserId, g.reasonCode])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  ]);
}

const evidenceOrder = (key: string) => Number(key.replace(/^\D+/, '')) || 0;

@Injectable()
export class RiskSnapshotService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('RiskSnapshot');
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly lastErrors = new Map<string, EvaluationError>();
  private polling = false;
  /** Engine thuần của Ban; thuộc tính để test giả lập lỗi toàn engine. */
  readonly engine = evaluateRisk;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  onApplicationBootstrap() {
    // Test gọi pollEvents/runHourly trực tiếp với đồng hồ tiêm vào.
    if (this.env.nodeEnv === 'test') return;
    this.timers.push(
      setInterval(() => void this.pollEvents(), EVENT_POLL_MS),
      setInterval(() => void this.runHourly(), HOURLY_MS),
    );
  }

  onModuleDestroy() {
    for (const timer of this.timers) clearInterval(timer);
  }

  /** EVENT: lưu snapshot cho task có fingerprint khác snapshot gần nhất (hoặc chưa có snapshot). */
  async pollEvents(now = this.clock.now()) {
    if (this.polling) return;
    this.polling = true;
    try {
      await this.forEachWorkspace('EVENT', now);
    } finally {
      this.polling = false;
    }
  }

  /** HOURLY: như EVENT, thêm task có kết quả đổi do thời gian trôi (ngưỡng 24/48/72...). */
  runHourly(now = this.clock.now()) {
    return this.forEachWorkspace('HOURLY', now);
  }

  private async forEachWorkspace(source: TriggerSource, now: Date) {
    const workspaces = await this.prisma.workspace.findMany({
      select: { id: true },
    });
    for (const { id } of workspaces) {
      try {
        await this.evaluateWorkspace(id, source, now);
        this.lastErrors.delete(id);
      } catch (error) {
        const code = evaluationErrorOf(error);
        // Lỗi lặp lại mỗi vòng kiểm chỉ ghi log một lần; không tạo snapshot LOW giả.
        if (this.lastErrors.get(id) !== code)
          this.logger.warn(
            `Đánh giá risk workspace ${id} thất bại (${source}): ${code}`,
            // Chỉ ghi ở log máy chủ; response API không mang chi tiết này.
            error instanceof Error ? error.stack : String(error),
          );
        this.lastErrors.set(id, code);
      }
    }
  }

  /**
   * Đánh giá cả workspace một lần (engine cần mọi task, R và capacity cho R06/R07/R09/R11/R12),
   * rồi lưu snapshot bất biến cho các task cần ghi. Trả về snapshot đã lưu theo taskId.
   */
  async evaluateWorkspace(
    workspaceId: string,
    source: TriggerSource,
    now: Date,
    manualTaskId?: string,
  ): Promise<Map<string, SnapshotRow>> {
    return this.prisma.$transaction(
      async (tx) => {
        // Tuần tự hóa các lần đánh giá cùng workspace (vòng kiểm, HOURLY, MANUAL, nhiều instance).
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'risk:' + workspaceId}, 0))`;
        const loaded = await loadWorkspaceRisk(tx, workspaceId, now);
        const results = this.engine(loaded.input);
        const latest = await this.latestByTask(
          tx,
          results.map((r) => r.taskId),
        );
        const toSave = results.filter((result) => {
          if (source === 'MANUAL') return result.taskId === manualTaskId;
          const previous = latest.get(result.taskId);
          if (
            !previous ||
            previous.inputFingerprint !==
              loaded.tasks.get(result.taskId)!.fingerprint
          )
            return true;
          return (
            source === 'HOURLY' &&
            outcomeKey({
              ...previous,
              gaps: previous.gaps.map((g) => ({
                ...g,
                horizonAt: g.horizonAt?.toISOString() ?? null,
              })),
            }) !== outcomeKey({ ...result, gaps: result.notEvaluated })
          );
        });
        const saved = new Map<string, SnapshotRow>();
        if (toSave.length > 0) {
          // Công bố snapshot dưới Task FOR UPDATE (hợp đồng khóa của AiContextPort), khóa theo thứ tự id.
          const ids = toSave.map((r) => r.taskId).sort();
          await tx.$queryRaw`SELECT id FROM tasks WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
          for (const result of toSave)
            saved.set(
              result.taskId,
              await this.persist(tx, result, loaded, source, now),
            );
        }
        // EVENT/HOURLY: sau bước trên mọi task chưa DONE đều có snapshot hiện hành. MANUAL chỉ ghi một task,
        // các task khác có thể còn snapshot cũ, nên để vòng EVENT kế tiếp (≤2s) đối soát alert.
        if (source !== 'MANUAL')
          await reconcileAlerts(
            tx,
            workspaceId,
            loaded,
            new Map([...latest, ...saved]),
            now,
          );
        return saved;
      },
      { timeout: 30_000, maxWait: 30_000 },
    );
  }

  private async persist(
    tx: Prisma.TransactionClient,
    result: RiskEngineResult,
    loaded: WorkspaceRisk,
    source: TriggerSource,
    now: Date,
  ): Promise<SnapshotRow> {
    const id = randomUUID();
    const { context, fingerprint } = loaded.tasks.get(result.taskId)!;
    // groupId của engine là bộ đếm trong workspace; đổi thành chuỗi opaque, ổn định trong snapshot.
    const opaque = (groupId: string) =>
      'g' +
      createHash('sha256')
        .update(`${id}:${groupId}`)
        .digest('hex')
        .slice(0, 16);
    return tx.riskSnapshot.create({
      data: {
        id,
        taskId: result.taskId,
        riskLevel: result.riskLevel,
        baseLevel: result.baseLevel,
        evaluationCoverage: result.evaluationCoverage,
        evaluatedAt: new Date(result.evaluatedAt),
        ruleVersion: result.ruleVersion,
        triggeredRules: result.triggeredRules,
        inputFingerprint: fingerprint,
        inputContext: context as unknown as Prisma.InputJsonObject,
        triggerSource: source,
        createdAt: now,
        evidence: {
          createMany: {
            data: result.evidence.map((e) => ({
              evidenceKey: e.id,
              groupKey: e.groupId ? opaque(e.groupId) : null,
              source: e.source,
              ruleId: e.ruleId,
              field: e.field,
              value: e.value === null ? Prisma.JsonNull : e.value,
              unit: e.field.endsWith('Hours')
                ? 'hours'
                : e.field.endsWith('Percent')
                  ? 'percent'
                  : null,
              createdAt: now,
            })),
          },
        },
        gaps: {
          createMany: {
            data: result.notEvaluated.map((g) => ({
              ruleId: g.ruleId,
              horizonAt: new Date(g.horizonAt),
              subjectUserId: g.subjectUserId,
              reasonCode: g.reasonCode,
              message: g.message,
              createdAt: now,
            })),
          },
        },
      },
      select: SNAPSHOT_SELECT,
    });
  }

  private async latestByTask(
    tx: Prisma.TransactionClient,
    taskIds: string[],
  ): Promise<Map<string, SnapshotRow>> {
    const rows = await tx.riskSnapshot.findMany({
      where: { taskId: { in: taskIds } },
      orderBy: [{ taskId: 'asc' }, ...LATEST_ORDER],
      distinct: ['taskId'],
      select: SNAPSHOT_SELECT,
    });
    return new Map(rows.map((row) => [row.taskId, row]));
  }

  /**
   * Snapshot gần nhất của task và currentness tại thời điểm đọc: current khi đánh giá lại hiện tại thành công
   * và fingerprint dữ liệu hiện tại khớp snapshot. Đọc trong tx của caller.
   */
  async currentState(
    tx: Prisma.TransactionClient,
    taskId: string,
    workspaceId: string,
    now = this.clock.now(),
  ): Promise<{
    snapshot: SnapshotRow | null;
    isCurrent: boolean;
    evaluationError: EvaluationError | null;
  }> {
    const [snapshot] = await tx.riskSnapshot.findMany({
      where: { taskId },
      orderBy: LATEST_ORDER,
      take: 1,
      select: SNAPSHOT_SELECT,
    });
    const loaded = await loadWorkspaceRisk(tx, workspaceId, now);
    let evaluationError: EvaluationError | null = null;
    try {
      this.engine(loaded.input);
    } catch (error) {
      evaluationError = evaluationErrorOf(error);
    }
    const isCurrent =
      !!snapshot &&
      evaluationError === null &&
      snapshot.inputFingerprint === loaded.tasks.get(taskId)?.fingerprint;
    return { snapshot: snapshot ?? null, isCurrent, evaluationError };
  }

  /** getCurrentTaskRisk — TASK_ACCESS ở guard. */
  async getCurrent(taskId: string, workspaceId: string, viewer: RiskViewer) {
    const state = await this.prisma.$transaction((tx) =>
      this.currentState(tx, taskId, workspaceId),
    );
    return {
      ...(state.snapshot
        ? { snapshot: formatSnapshot(state.snapshot, viewer) }
        : {}),
      isCurrent: state.isCurrent,
      evaluationError: state.evaluationError,
    };
  }

  /** listTaskRiskSnapshots — TASK_ACCESS ở guard; snapshot bất biến, mới nhất trước. */
  async listHistory(
    taskId: string,
    viewer: RiskViewer,
    query: PageQuery,
  ): Promise<Page<ReturnType<typeof formatSnapshot>>> {
    const [rows, total] = await Promise.all([
      this.prisma.riskSnapshot.findMany({
        where: { taskId },
        orderBy: LATEST_ORDER,
        ...pageArgs(query),
        select: SNAPSHOT_SELECT,
      }),
      this.prisma.riskSnapshot.count({ where: { taskId } }),
    ]);
    return {
      items: rows.map((row) => formatSnapshot(row, viewer)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** evaluateTaskRisk — WORKSPACE_MANAGER ở guard; MANUAL, thời điểm lấy từ đồng hồ server. */
  async evaluateManual(
    taskId: string,
    workspaceId: string,
    viewer: RiskViewer,
  ) {
    const task = await this.prisma.task.findUniqueOrThrow({
      where: { id: taskId },
      select: { status: true },
    });
    if (task.status === 'DONE')
      throw inputInvalid('status', 'Task DONE không được đánh giá risk.');
    let saved: Map<string, SnapshotRow>;
    try {
      saved = await this.evaluateWorkspace(
        workspaceId,
        'MANUAL',
        this.clock.now(),
        taskId,
      );
    } catch (error) {
      if (error instanceof RiskInputError)
        throw inputInvalid(
          error.field,
          'Dữ liệu đầu vào Risk Engine thiếu hoặc sai miền.',
        );
      if (error instanceof ApiException) throw error;
      this.logger.error(
        `Đánh giá risk MANUAL task ${taskId} thất bại`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new ApiException(
        'RISK_EVALUATION_FAILED',
        503,
        'Risk Engine không hoàn tất; snapshot cũ không được coi là hiện hành.',
      );
    }
    const snapshot = saved.get(taskId);
    if (!snapshot)
      throw inputInvalid('status', 'Task DONE không được đánh giá risk.');
    return {
      status: 'SUCCESS' as const,
      snapshot: formatSnapshot(snapshot, viewer),
      isCurrent: true,
    };
  }
}

function inputInvalid(field: string, message: string) {
  return new ApiException('RISK_INPUT_INVALID', 422, message, {
    fields: { [field]: [message] },
  });
}

export function sortedEvidence(row: SnapshotRow) {
  return [...row.evidence].sort(
    (a, b) => evidenceOrder(a.evidenceKey) - evidenceOrder(b.evidenceKey),
  );
}

export function formatSnapshot(row: SnapshotRow, viewer: RiskViewer) {
  return {
    id: row.id,
    taskId: row.taskId,
    riskLevel: row.riskLevel,
    baseLevel: row.baseLevel,
    evaluatedAt: row.evaluatedAt.toISOString(),
    ruleVersion: row.ruleVersion,
    triggeredRules: row.triggeredRules,
    evaluationCoverage: row.evaluationCoverage,
    notEvaluated: row.gaps.map((g) => ({
      ruleId: g.ruleId,
      horizonAt: g.horizonAt?.toISOString() ?? null,
      subjectUserId: redactGapSubject(g.subjectUserId, viewer),
      reasonCode: g.reasonCode,
      message: g.message,
    })),
    evidence: redactEvidence(row.taskId, sortedEvidence(row), viewer).map(
      (e) => ({
        id: e.evidenceKey,
        source: e.source,
        ...(e.ruleId ? { ruleId: e.ruleId } : {}),
        field: e.field,
        value: e.value as string | number | boolean | null,
        unit: e.unit,
        groupId: e.groupKey,
      }),
    ),
    inputFingerprint: row.inputFingerprint,
    triggerSource: row.triggerSource,
  };
}
