import { Inject, Injectable, Logger } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import type {
  AiMessage,
  AiThread,
  Prisma,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AI_ASSIGNMENT_ACCESS,
  AI_CONTEXT,
  type AiAssignmentAccessPort,
  type AiCallerScope,
  type AiContext,
  type AiContextPort,
} from './ai-context.port.js';
import {
  AI_MESSAGE_LIMIT,
  AI_PROCESSING_LEASE_MS,
  AI_THREAD_TTL_MS,
} from './ai.constants.js';
import type { AiMessageCreateRequest } from './ai.dto.js';
import { contextVisibilityKeys, projectContext } from './ai-evidence.js';
import {
  AI_PROVIDER,
  type RiskChatProvider,
  type ProviderResult,
} from './ai-provider.port.js';
import {
  aiContextChanged,
  aiContextUnavailable,
  aiTurnInProgress,
  buildProviderInput,
  callProvider,
  checkProviderResult,
  contextFingerprint,
  failedResponse,
  isProviderError,
  storedVisibilityKeys,
} from './ai-turn.js';

type Db = Prisma.TransactionClient;
type ThreadWithMessages = AiThread & { messages: AiMessage[] };
type TurnLease = Pick<AiThread, 'id' | 'version'>;

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(AI_ASSIGNMENT_ACCESS)
    private readonly assignments: AiAssignmentAccessPort,
    @Inject(AI_CONTEXT) private readonly contexts: AiContextPort,
    @Inject(AI_PROVIDER) private readonly provider: RiskChatProvider,
  ) {}

  get(taskId: string, userId: string) {
    return this.transaction(async (tx) => {
      const scope = await this.requireAccess(tx, taskId, userId);
      const thread = await lockThread(tx, scope);
      const now = this.clock.now();
      const active = thread && !expired(thread, now) ? thread : null;
      const messages = active?.messages ?? [];
      const visible = await this.visibleAssistantIds(tx, scope, messages);
      return {
        thread: {
          id: active?.id ?? null,
          messageCount: active?.messages.length ?? 0,
          lastMessageAt: active?.lastMessageAt ?? null,
          expiresAt: active?.expiresAt ?? null,
          processing: active ? processing(active, now) : false,
        },
        messages: messages.map((message) =>
          messageView(message, visible.has(message.id)),
        ),
      };
    });
  }

  async delete(taskId: string, userId: string): Promise<void> {
    await this.transaction(async (tx) => {
      const scope = await this.requireAccess(tx, taskId, userId);
      await lockThreadKey(tx, scope);
      await tx.aiThread.deleteMany({ where: ownerKey(scope) });
    });
  }

  async send(taskId: string, userId: string, body: AiMessageCreateRequest) {
    const clientMessageId = body.clientMessageId.toLowerCase();
    const start = await this.transaction(async (tx) => {
      const scope = await this.requireAccess(tx, taskId, userId);
      await lockThreadKey(tx, scope);
      let thread = await lockThread(tx, scope);
      const now = this.clock.now();
      if (thread && expired(thread, now)) {
        await tx.aiThread.delete({ where: { id: thread.id } });
        thread = null;
      }

      if (thread && processing(thread, now)) throw aiTurnInProgress();
      const replay = thread?.messages.filter(
        (message) => message.clientMessageId === clientMessageId,
      );
      if (replay?.length === 2) {
        const [userMessage, assistantMessage] = replay;
        if (
          assistantMessage.status === 'SUCCESS' &&
          !(await this.visibleAssistantIds(tx, scope, [assistantMessage])).has(
            assistantMessage.id,
          )
        ) {
          throw new ApiException(
            'FORBIDDEN',
            403,
            'Bạn không có quyền xem câu trả lời AI đã lưu.',
          );
        }
        const context =
          assistantMessage.status === 'FAILED'
            ? await this.currentContext(tx, scope)
            : null;
        return {
          kind: 'replay',
          userMessage,
          assistantMessage,
          context,
        } as const;
      }

      const context = await this.currentContext(tx, scope);
      if (!context) throw aiContextUnavailable();
      const fingerprint = contextFingerprint(scope, context);
      const messages = thread?.messages ?? [];
      const visible = await this.visibleAssistantIds(tx, scope, messages);
      const input = buildProviderInput(
        body.content,
        context,
        messages.filter(
          (message) => message.role === 'USER' || visible.has(message.id),
        ),
      );
      const processingStartedAt = this.clock.now();
      const select = { id: true, version: true } as const;
      const lease = thread
        ? await tx.aiThread.update({
            where: { id: thread.id },
            data: { processingStartedAt, version: { increment: 1 } },
            select,
          })
        : await tx.aiThread.create({
            data: {
              ...ownerKey(scope),
              processingStartedAt,
              createdAt: processingStartedAt,
            },
            select,
          });
      return { kind: 'turn', lease, fingerprint, input } as const;
    });

    if (start.kind === 'replay') {
      return turnResponse(
        start.userMessage,
        start.assistantMessage,
        start.context,
      );
    }

    let finalized;
    try {
      const result = await callProvider(this.provider, start.input.turn);
      finalized = await this.transaction(async (tx) => {
        const scope = await this.requireAccess(tx, taskId, userId, true);
        const thread = await lockThread(tx, scope);
        const context = await this.currentContext(tx, scope);
        if (
          !context ||
          contextFingerprint(scope, context) !== start.fingerprint
        ) {
          throw aiContextChanged();
        }
        const currentKeys = contextVisibilityKeys(context);
        const inherited = start.input.visibilityKeys.filter(
          (key) => !currentKeys.has(key),
        );
        if (inherited.length) {
          const granted = new Set(
            await this.contexts.readVisibleKeys(tx, scope, inherited),
          );
          if (!inherited.every((key) => granted.has(key)))
            throw aiContextChanged();
        }
        const now = this.clock.now();
        if (
          !thread ||
          thread.id !== start.lease.id ||
          thread.version !== start.lease.version ||
          !processing(thread, now) ||
          expired(thread, now)
        ) {
          throw aiContextChanged();
        }

        // Map even invalid provider output only after the fresh ACL/context checks.
        const checked = checkProviderResult(result, context);
        return this.persistTurn(
          tx,
          thread,
          clientMessageId,
          start.input.turn.question,
          checked,
          start.fingerprint,
          context,
          scope.taskVersion,
          now,
          start.input.visibilityKeys,
        );
      });
    } catch (error) {
      await this.release(start.lease).catch(() => {
        this.logger.error(
          'Không thể giải phóng lượt AI. Lượt sẽ hết hạn theo lease.',
        );
      });
      throw error;
    }
    return turnResponse(
      finalized.userMessage,
      finalized.assistantMessage,
      finalized.context,
    );
  }

  private async transaction<T>(run: (tx: Db) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(run);
    } catch (error) {
      if (error instanceof ApiException) throw error;
      // Database errors can include query arguments containing chat content.
      this.logger.error('Giao dịch AI gặp lỗi không dự kiến.');
      throw new ApiException('INTERNAL_ERROR', 500, 'Đã xảy ra lỗi hệ thống.');
    }
  }

  private async requireAccess(
    tx: Db,
    taskId: string,
    userId: string,
    afterProvider = false,
  ): Promise<AiCallerScope> {
    const forbidden = new ApiException(
      'FORBIDDEN',
      403,
      'Bạn không có quyền sử dụng AI Chat cho task này.',
    );
    const hidden = afterProvider
      ? forbidden
      : new ApiException('NOT_FOUND', 404, 'Không tìm thấy task được yêu cầu.');
    const [task] = await tx.$queryRaw<
      Array<Pick<AiCallerScope, 'workspaceId' | 'teamId' | 'taskVersion'>>
    >`
      SELECT team.workspace_id AS "workspaceId", task.team_id AS "teamId", task.version AS "taskVersion"
      FROM tasks task JOIN teams team ON team.id = task.team_id
      WHERE task.id = ${taskId}::uuid
      FOR SHARE OF task, team
    `;
    if (!task) throw hidden;

    const [membership] = await tx.$queryRaw<
      Array<{ role: AiCallerScope['role'] }>
    >`
      SELECT membership.role::text AS role
      FROM workspace_memberships membership JOIN accounts account ON account.id = membership.user_id
      WHERE membership.workspace_id = ${task.workspaceId}::uuid AND account.id = ${userId}::uuid
        AND membership.status = 'ACTIVE' AND account.is_active
      FOR SHARE OF membership, account
    `;
    if (!membership) throw hidden;

    const scope = {
      ...task,
      taskId: taskId.toLowerCase(),
      userId: userId.toLowerCase(),
      role: membership.role,
    };
    if (scope.role === 'MEMBER') {
      const [teamMembership] = await tx.$queryRaw<Array<{ active: boolean }>>`
        SELECT status = 'ACTIVE' AS active FROM team_memberships
        WHERE team_id = ${task.teamId}::uuid AND user_id = ${userId}::uuid FOR SHARE
      `;
      if (!teamMembership?.active) throw hidden;
      if (!(await this.assignments.isActiveResponsible(tx, scope)))
        throw forbidden;
    }
    return scope;
  }

  private async currentContext(
    tx: Db,
    scope: AiCallerScope,
  ): Promise<AiContext | null> {
    const current = await this.contexts.readCurrent(tx, scope);
    const context = current ? projectContext(current) : null;
    if (!context) return null;
    const keys = [...contextVisibilityKeys(context)].sort();
    const granted = new Set(
      await this.contexts.readVisibleKeys(tx, scope, keys),
    );
    if (!granted.has(context.visibilityKey)) return null;
    return {
      ...context,
      evidence: context.evidence.filter((item) =>
        granted.has(item.visibilityKey),
      ),
    };
  }

  private async visibleAssistantIds(
    tx: Db,
    scope: AiCallerScope,
    messages: readonly AiMessage[],
  ): Promise<Set<string>> {
    const requiredByMessage = new Map<string, readonly string[]>();
    for (const message of messages) {
      if (message.role !== 'ASSISTANT') continue;
      const keys = storedVisibilityKeys(message);
      if (keys) requiredByMessage.set(message.id, keys);
    }
    if (!requiredByMessage.size) return new Set();
    const keys = [...new Set([...requiredByMessage.values()].flat())].sort();
    const granted = new Set(
      await this.contexts.readVisibleKeys(tx, scope, keys),
    );
    return new Set(
      [...requiredByMessage]
        .filter(([, required]) => required.every((key) => granted.has(key)))
        .map(([id]) => id),
    );
  }

  private async persistTurn(
    tx: Db,
    thread: ThreadWithMessages,
    clientMessageId: string,
    question: string,
    result: ProviderResult,
    fingerprint: string,
    context: AiContext,
    taskVersion: number,
    now: Date,
    visibilityKeys: string[],
  ) {
    const previousMessageIds = thread.messages
      .slice(0, Math.max(0, thread.messages.length + 2 - AI_MESSAGE_LIMIT))
      .map(({ id }) => id);
    if (previousMessageIds.length) {
      await tx.aiMessage.deleteMany({
        where: { threadId: thread.id, id: { in: previousMessageIds } },
      });
    }

    const base = {
      threadId: thread.id,
      clientMessageId,
      turnVersion: thread.version,
      createdAt: now,
    };
    const userMessage = await tx.aiMessage.create({
      data: { ...base, role: 'USER', content: question },
    });
    const assistantMessage = await tx.aiMessage.create({
      data: {
        ...base,
        role: 'ASSISTANT',
        resultMessageCount:
          thread.messages.length - previousMessageIds.length + 2,
        contextFingerprint: fingerprint,
        visibilityKeys,
        context: {
          taskVersion,
          snapshotId: context.snapshotId,
          riskLevel: context.riskLevel,
        },
        ...(result.ok
          ? {
              status: 'SUCCESS',
              content: result.content,
              evidenceRefs: result.evidenceIds.map((evidenceId) => ({
                snapshotId: context.snapshotId,
                evidenceId,
              })),
              suggestions: result.suggestions.map(({ title, description }) => ({
                title,
                description,
              })),
              provider: result.provider,
              model: result.model,
              latencyMs: result.latencyMs,
            }
          : {
              status: 'FAILED',
              content: '',
              errorCode: result.errorCode,
              retryable: result.retryable,
            }),
      },
    });
    await tx.aiThread.update({
      where: { id: thread.id },
      data: {
        processingStartedAt: null,
        lastMessageAt: now,
        expiresAt: expiresAt(now),
      },
    });
    return { userMessage, assistantMessage, context };
  }

  private async release(lease: TurnLease): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const where = { ...lease, processingStartedAt: { not: null } };
      await tx.aiThread.deleteMany({
        where: { ...where, lastMessageAt: null },
      });
      await tx.aiThread.updateMany({
        where,
        data: { processingStartedAt: null },
      });
    });
  }
}

function ownerKey({ workspaceId, taskId, userId }: AiCallerScope) {
  return { workspaceId, taskId, userId };
}

/** Serialize acquire, dedup and DELETE even before a row exists. */
async function lockThreadKey(tx: Db, scope: AiCallerScope): Promise<void> {
  const key = `ai-thread:${scope.workspaceId}:${scope.taskId}:${scope.userId}`;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

/** Protect visibility and finalization from concurrent DELETE and the retention job. */
async function lockThread(
  tx: Db,
  scope: AiCallerScope,
): Promise<ThreadWithMessages | null> {
  const [row] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM ai_threads WHERE workspace_id = ${scope.workspaceId}::uuid
      AND task_id = ${scope.taskId}::uuid AND user_id = ${scope.userId}::uuid FOR UPDATE
  `;
  if (!row) return null;
  return tx.aiThread.findUniqueOrThrow({
    where: { id: row.id },
    include: {
      messages: { orderBy: [{ turnVersion: 'asc' }, { role: 'asc' }] },
    },
  });
}

function expired(thread: AiThread, now: Date): boolean {
  return Boolean(thread.expiresAt && thread.expiresAt <= now);
}

function processing(thread: AiThread, now: Date): boolean {
  return Boolean(
    thread.processingStartedAt &&
    now.getTime() - thread.processingStartedAt.getTime() <
      AI_PROCESSING_LEASE_MS,
  );
}

function expiresAt(messageAt: Date): Date {
  return new Date(messageAt.getTime() + AI_THREAD_TTL_MS);
}

function messageView(message: AiMessage, visible = true) {
  const { id, role, content, createdAt, status } = message;
  const base = { id, role, content, createdAt, status };
  if (role === 'USER') return base;
  const safeError = isProviderError(message.errorCode)
    ? message.errorCode
    : null;
  if (!visible) return { ...base, content: '', errorCode: safeError };
  const {
    evidenceRefs,
    suggestions,
    context,
    provider,
    model,
    latencyMs,
    usage,
  } = message;
  return {
    ...base,
    errorCode: safeError,
    evidenceRefs,
    suggestions,
    context,
    provider,
    model,
    latencyMs,
    usage,
  };
}

function turnResponse(
  userMessage: AiMessage,
  assistantMessage: AiMessage,
  context: AiContext | null,
) {
  if (assistantMessage.status === 'FAILED')
    throw failedResponse(assistantMessage, context);
  return {
    userMessage: messageView(userMessage),
    assistantMessage: messageView(assistantMessage),
    thread: {
      id: assistantMessage.threadId,
      messageCount: assistantMessage.resultMessageCount,
      lastMessageAt: assistantMessage.createdAt,
      expiresAt: expiresAt(assistantMessage.createdAt),
      processing: false,
    },
  };
}
