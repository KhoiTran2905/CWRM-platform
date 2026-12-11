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
import { failureReason } from '../common/errors/failure-reason.js';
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

/** ID snapshot mới nhất của từng task; DISTINCT ON vì lịch sử là bất biến và tăng mãi. */
export async function latestSnapshotIds(
  tx: Prisma.TransactionClient,
  taskIds: string[],
): Promise<string[]> {
  if (taskIds.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON (task_id) id FROM risk_snapshots
    WHERE task_id = ANY(${taskIds}::uuid[])
    ORDER BY task_id, evaluated_at DESC, created_at DESC`;
  return rows.map((row) => row.id);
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
  /**
   * Lỗi của lần đánh giá gần nhất theo workspace; còn lỗi thì không snapshot nào được coi là hiện hành (C53-RV02).
   * shortcut: nằm trong bộ nhớ nên chỉ đúng với một instance; chạy nhiều instance thì chuyển thành cột ở workspaces.
   */
  private readonly lastErrors = new Map<string, EvaluationError>();
  /** Lỗi khi chưa đọc được danh sách workspace, nên áp cho mọi workspace. */
  private systemError: EvaluationError | null = null;
  /** Workspace vừa lỗi: lượt EVENT thành công kế tiếp so cả kết quả theo giờ, vì lượt lỗi có thể là HOURLY. */
  private readonly recheck = new Set<string>();
  private polling = false;
  /** Engine thuần của Ban và loader; thuộc tính để test giả lập lỗi toàn lượt đánh giá. */
  readonly engine = evaluateRisk;
  readonly load = loadWorkspaceRisk;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  onApplicationBootstrap() {
    // Test gọi pollEvents/runHourly trực tiếp với đồng hồ tiêm vào.
    if (this.env.nodeEnv === 'test') return;
    // Lúc server tắt, thời gian vẫn trôi nhưng fingerprint không đổi: không chờ hết 60 phút đầu (NQ05).
    void this.runHourly();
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
    let workspaces: { id: string }[];
    try {
      workspaces = await this.prisma.workspace.findMany({
        select: { id: true },
      });
    } catch (error) {
      // Mất database: hàm chạy từ timer nên phải nuốt lỗi ở đây, nếu không tiến trình sẽ dừng.
      if (!this.systemError) this.warn('mọi workspace', source, error);
      this.systemError = 'RISK_EVALUATION_FAILED';
      return;
    }
    if (this.systemError) {
      // Chưa workspace nào được đánh giá lại: chuyển lỗi chung thành lỗi riêng, gỡ dần khi từng workspace thành công.
      for (const { id } of workspaces) this.fail(id, source, null);
      this.systemError = null;
    }
    for (const { id } of workspaces) {
      try {
        await this.evaluateWorkspace(id, source, now);
        this.lastErrors.delete(id);
        this.recheck.delete(id);
      } catch (error) {
        this.fail(id, source, error);
      }
    }
  }

  private fail(workspaceId: string, source: TriggerSource, error: unknown) {
    const code = evaluationErrorOf(error);
    // Lỗi lặp lại mỗi vòng kiểm chỉ ghi log một lần; không tạo snapshot LOW giả.
    if (error !== null && this.lastErrors.get(workspaceId) !== code)
      this.warn(`workspace ${workspaceId}`, source, error);
    this.lastErrors.set(workspaceId, code);
    this.recheck.add(workspaceId);
  }

  private warn(target: string, source: TriggerSource, error: unknown) {
    // C53-RV06: message, stack và metadata của lỗi có thể chứa credential nên không được ghi.
    this.logger.warn(
      `Đánh giá risk ${target} thất bại (${source}): ${evaluationErrorOf(error)}, ${failureReason(error, { includeDriverCodes: false })}`,
    );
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
        const loaded = await this.load(tx, workspaceId, now);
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
            (source === 'HOURLY' || this.recheck.has(workspaceId)) &&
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
      where: { id: { in: await latestSnapshotIds(tx, taskIds) } },
      select: SNAPSHOT_SELECT,
    });
    return new Map(rows.map((row) => [row.taskId, row]));
  }

  /**
   * Điều kiện hiện hành tại thời điểm đọc: lần đánh giá gần nhất không lỗi và engine chạy được trên dữ liệu hiện tại.
   * tasks null khi có lỗi: khi đó không snapshot nào là hiện hành.
   */
  async currentInputs(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    now = this.clock.now(),
  ): Promise<{
    tasks: WorkspaceRisk['tasks'] | null;
    evaluationError: EvaluationError | null;
  }> {
    const recorded = this.systemError ?? this.lastErrors.get(workspaceId);
    if (recorded) return { tasks: null, evaluationError: recorded };
    const loaded = await this.load(tx, workspaceId, now);
    try {
      this.engine(loaded.input);
    } catch (error) {
      return { tasks: null, evaluationError: evaluationErrorOf(error) };
    }
    return { tasks: loaded.tasks, evaluationError: null };
  }

  /**
   * Snapshot gần nhất của task và currentness: current khi currentInputs không lỗi và fingerprint dữ liệu hiện tại
   * khớp snapshot. Đọc trong tx của caller; lỗi đọc dữ liệu được ném ra để caller không commit một tx đã hỏng.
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
    const snapshot = await this.latestSnapshot(tx, taskId);
    const { tasks, evaluationError } = await this.currentInputs(
      tx,
      workspaceId,
      now,
    );
    const isCurrent =
      !!snapshot &&
      snapshot.inputFingerprint === tasks?.get(taskId)?.fingerprint;
    return { snapshot, isCurrent, evaluationError };
  }

  private latestSnapshot(
    tx: Prisma.TransactionClient,
    taskId: string,
  ): Promise<SnapshotRow | null> {
    return tx.riskSnapshot.findFirst({
      where: { taskId },
      orderBy: LATEST_ORDER,
      select: SNAPSHOT_SELECT,
    });
  }

  /** getCurrentTaskRisk — TASK_ACCESS ở guard. */
  async getCurrent(taskId: string, workspaceId: string, viewer: RiskViewer) {
    const state = await this.prisma
      .$transaction((tx) => this.currentState(tx, taskId, workspaceId))
      .catch(async (error: unknown) => {
        // Không đọc được dữ liệu đầu vào: vẫn trả snapshot gần nhất, nhưng không phải hiện hành.
        this.warn(`workspace ${workspaceId} (khi đọc)`, 'EVENT', error);
        return {
          snapshot: await this.latestSnapshot(this.prisma, taskId),
          isCurrent: false,
          evaluationError: evaluationErrorOf(error),
        };
      });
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
      this.fail(workspaceId, 'MANUAL', error);
      if (error instanceof RiskInputError)
        throw inputInvalid(
          error.field,
          'Dữ liệu đầu vào Risk Engine thiếu hoặc sai miền.',
        );
      throw new ApiException(
        'RISK_EVALUATION_FAILED',
        503,
        'Risk Engine không hoàn tất; snapshot cũ không được coi là hiện hành.',
      );
    }
    this.lastErrors.delete(workspaceId);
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
