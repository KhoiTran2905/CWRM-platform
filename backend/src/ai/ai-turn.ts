import { createHash } from 'node:crypto';
import { ApiException } from '../common/errors/api.exception.js';
import type { AiMessage } from '../generated/prisma/client.js';
import type { AiCallerScope, AiContext } from './ai-context.port.js';
import { contextVisibilityKeys, isVisibilityKey } from './ai-evidence.js';
import {
  AI_PROMPT_MAX_BYTES,
  AI_PROMPT_MESSAGE_LIMIT,
  AI_PROVIDER_TIMEOUT_MS,
} from './ai.constants.js';
import type {
  AiProviderErrorCode,
  ProviderTurn,
  ProviderResult,
  RiskChatProvider,
} from './ai-provider.port.js';

export const aiContextUnavailable = () =>
  new ApiException(
    'AI_CONTEXT_UNAVAILABLE',
    422,
    'Ngữ cảnh AI hiện chưa sẵn sàng.',
  );

export const aiContextChanged = () =>
  new ApiException(
    'AI_CONTEXT_CHANGED',
    409,
    'Ngữ cảnh AI đã thay đổi. Vui lòng gửi lại.',
  );

export const aiTurnInProgress = () =>
  new ApiException('AI_TURN_IN_PROGRESS', 409, 'Thread đang có lượt xử lý.');

export async function callProvider(
  provider: RiskChatProvider,
  input: ProviderTurn,
): Promise<ProviderResult> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      provider.generate(structuredClone(input)),
      new Promise<ProviderResult>((resolve) => {
        timer = setTimeout(() => {
          resolve({ ok: false, errorCode: 'AI_TIMEOUT', retryable: true });
        }, AI_PROVIDER_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return { ok: false, errorCode: 'AI_PROVIDER_ERROR', retryable: true };
  } finally {
    clearTimeout(timer);
  }
}

const providerErrors: Record<
  AiProviderErrorCode,
  { status: number; message: string }
> = {
  AI_TIMEOUT: { status: 503, message: 'Dịch vụ AI không phản hồi kịp.' },
  AI_QUOTA_EXCEEDED: {
    status: 503,
    message: 'Dịch vụ AI đã đạt giới hạn sử dụng.',
  },
  AI_PROVIDER_ERROR: { status: 502, message: 'Dịch vụ AI gặp lỗi.' },
  AI_OUTPUT_INVALID: { status: 502, message: 'Kết quả AI không hợp lệ.' },
};

export function failedResponse(
  message: AiMessage,
  context: AiContext | null,
): ApiException {
  if (!isProviderError(message.errorCode) || message.retryable === null) {
    throw new Error('Invalid stored AI failure');
  }
  const { status, message: description } = providerErrors[message.errorCode];
  return new ApiException(message.errorCode, status, description, {
    retryable: message.retryable,
    messageId: message.id,
    fallbackExplanation: fallbackExplanation(context),
  });
}

const fallbackHoursFormat = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 2,
  useGrouping: false,
});

function fallbackExplanation(context: AiContext | null): string | null {
  if (!context?.snapshotId) return null;
  const evidence = context.evidence
    .filter(
      ({ provenance, value }) =>
        provenance === 'SNAPSHOT_EVIDENCE' && value !== null && value !== '',
    )
    .slice(0, 6)
    .map(({ ruleId, field, value, unit }) => {
      const label = ruleId ? `${ruleId} ${field}` : field;
      const displayValue =
        unit === 'hours' && typeof value === 'number'
          ? fallbackHoursFormat.format(value)
          : String(value);
      return `${label} = ${displayValue}${unit ? ` ${unit}` : ''}`;
    })
    .filter((line) => Buffer.byteLength(line, 'utf8') <= 240);
  return evidence.length ? `Dữ kiện hiện hành: ${evidence.join('; ')}.` : null;
}

export function contextFingerprint(
  scope: AiCallerScope,
  context: AiContext,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([scope.role, scope.teamId, scope.taskVersion, context]),
    )
    .digest('hex');
}

const MAX_VISIBILITY_KEYS = 512;

export function storedVisibilityKeys(
  message: AiMessage,
): readonly string[] | null {
  const keys = message.visibilityKeys;
  return Array.isArray(keys) &&
    keys.length > 0 &&
    keys.length <= MAX_VISIBILITY_KEYS &&
    keys.every(isVisibilityKey)
    ? keys
    : null;
}

export function buildProviderInput(
  question: string,
  context: AiContext,
  visibleMessages: readonly AiMessage[],
): { turn: ProviderTurn; visibilityKeys: string[] } {
  const evidence = context.evidence.map(({ id, field, value, groupId }) => ({
    id,
    field,
    value,
    groupId: groupId ?? undefined,
  }));
  const keys = contextVisibilityKeys(context);
  const history: Array<ProviderTurn['history'][number]> = [];
  if (
    keys.size > MAX_VISIBILITY_KEYS ||
    jsonBytes({ question, history, evidence }) > AI_PROMPT_MAX_BYTES
  ) {
    throw aiContextUnavailable();
  }

  for (const message of [...visibleMessages].reverse()) {
    if (history.length === AI_PROMPT_MESSAGE_LIMIT - 1) break;
    if (message.role === 'ASSISTANT' && message.status !== 'SUCCESS') continue;
    const inherited =
      message.role === 'ASSISTANT' ? storedVisibilityKeys(message) : [];
    if (!inherited) continue;
    const newKeys = inherited.filter((key) => !keys.has(key));
    if (keys.size + newKeys.length > MAX_VISIBILITY_KEYS) continue;
    const entry = { role: message.role, content: message.content };
    if (
      jsonBytes({ question, history: [entry, ...history], evidence }) >
      AI_PROMPT_MAX_BYTES
    ) {
      break;
    }
    history.unshift(entry);
    newKeys.forEach((key) => keys.add(key));
  }

  return {
    turn: { question, history, evidence },
    visibilityKeys: [...keys].sort(),
  };
}

function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

const invalidOutput = {
  ok: false,
  errorCode: 'AI_OUTPUT_INVALID',
  retryable: true,
} as const;

export function isProviderError(code: unknown): code is AiProviderErrorCode {
  return typeof code === 'string' && Object.hasOwn(providerErrors, code);
}

function safeText(value: unknown, maxBytes: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    !value.includes('\u0000') &&
    Buffer.byteLength(value, 'utf8') <= maxBytes
  );
}

export type CheckedProviderResult =
  | Extract<ProviderResult, { ok: false }>
  | (Extract<ProviderResult, { ok: true }> & {
      evidenceRefs: { snapshotId: string; evidenceId: string }[];
    });

/** Check all selections against the projected, currently authorized context before deriving citations. */
export function checkProviderResult(
  result: ProviderResult,
  context: AiContext,
  onInvalid?: (reason: 'RESULT_SHAPE' | 'RESULT_EVIDENCE') => void,
): CheckedProviderResult {
  if (
    result?.ok === false &&
    isProviderError(result.errorCode) &&
    typeof result.retryable === 'boolean'
  ) {
    return {
      ok: false,
      errorCode: result.errorCode,
      retryable: result.retryable,
    };
  }
  if (
    result?.ok !== true ||
    !safeText(result.content, 12_000) ||
    !safeText(result.provider, 120) ||
    !safeText(result.model, 160) ||
    !Number.isInteger(result.latencyMs) ||
    result.latencyMs < 0 ||
    result.latencyMs > 2_147_483_647 ||
    !Array.isArray(result.evidenceIds) ||
    !Array.isArray(result.suggestions) ||
    result.suggestions.length > 3 ||
    result.suggestions.some(
      (item) =>
        !safeText(item?.title, 500) || !safeText(item.description, 2_000),
    )
  ) {
    onInvalid?.('RESULT_SHAPE');
    return invalidOutput;
  }

  const allowed = new Map(context.evidence.map((fact) => [fact.id, fact]));
  const evidenceIds = [...new Set(result.evidenceIds)];
  if (
    result.evidenceIds.length > allowed.size ||
    evidenceIds.some((id) => !allowed.has(id))
  ) {
    onInvalid?.('RESULT_EVIDENCE');
    return invalidOutput;
  }
  const { snapshotId } = context;
  return {
    ok: true,
    content: result.content,
    evidenceIds,
    evidenceRefs:
      snapshotId === null
        ? []
        : evidenceIds
            .filter((id) => allowed.get(id)?.provenance === 'SNAPSHOT_EVIDENCE')
            .map((evidenceId) => ({ snapshotId, evidenceId })),
    suggestions: result.suggestions.map(({ title, description }) => ({
      title,
      description,
    })),
    provider: result.provider,
    model: result.model,
    latencyMs: result.latencyMs,
  };
}
