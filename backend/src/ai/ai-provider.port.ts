import type { ErrorCode } from '../common/errors/error-codes.js';

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export type AiProviderErrorCode = Extract<
  ErrorCode,
  'AI_TIMEOUT' | 'AI_QUOTA_EXCEEDED' | 'AI_PROVIDER_ERROR' | 'AI_OUTPUT_INVALID'
>;

export interface AiSuggestion {
  title: string;
  description: string;
}

export interface ProviderTurn {
  question: string;
  history: ReadonlyArray<{ role: 'USER' | 'ASSISTANT'; content: string }>;
  evidence: ReadonlyArray<{
    id: string;
    field: string;
    value: string | number | boolean | null;
    groupId?: string;
  }>;
}

export type ProviderResult =
  | {
      ok: true;
      content: string;
      evidenceIds: readonly string[];
      suggestions: readonly AiSuggestion[];
      provider: string;
      model: string;
      latencyMs: number;
    }
  | { ok: false; errorCode: AiProviderErrorCode; retryable: boolean };

export interface RiskChatProvider {
  /** Return normalized output after semantic validation against the input facts. */
  generate(turn: ProviderTurn): Promise<ProviderResult>;
}
