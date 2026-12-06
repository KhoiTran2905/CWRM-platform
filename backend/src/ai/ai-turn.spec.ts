import type { AiCallerScope, AiContext } from './ai-context.port.js';
import { projectContext } from './ai-evidence.js';
import type { RiskChatProvider } from './ai-provider.port.js';
import { AI_PROMPT_MAX_BYTES, AI_PROVIDER_TIMEOUT_MS } from './ai.constants.js';
import {
  buildProviderInput,
  callProvider,
  contextFingerprint,
} from './ai-turn.js';
import type { AiMessage } from '../generated/prisma/client.js';

const scope: AiCallerScope = {
  workspaceId: 'workspace',
  teamId: 'team',
  taskId: 'task',
  userId: 'caller',
  role: 'MEMBER',
  taskVersion: 1,
};
const context: AiContext = {
  snapshotId: 'c81c293a-97d7-4454-988c-b211b0195d65',
  riskLevel: 'LOW',
  visibilityKey: 'risk-metadata',
  evidence: [],
};
function message(content: string, extra: Partial<AiMessage> = {}): AiMessage {
  return {
    id: 'message',
    threadId: 'thread',
    clientMessageId: 'request',
    turnVersion: 1,
    content,
    role: 'USER',
    status: null,
    errorCode: null,
    retryable: null,
    resultMessageCount: null,
    contextFingerprint: null,
    visibilityKeys: null,
    evidenceRefs: [],
    suggestions: [],
    context: null,
    provider: null,
    model: null,
    latencyMs: null,
    usage: null,
    createdAt: new Date('2026-12-06T00:00:00Z'),
    ...extra,
  };
}

describe('WP-040A provider boundary', () => {
  it('has the exact structural signature from the Risk Chat handoff', () => {
    interface HandoffTurn {
      question: string;
      history: ReadonlyArray<{ role: 'USER' | 'ASSISTANT'; content: string }>;
      evidence: ReadonlyArray<{
        id: string;
        field: string;
        value: string | number | boolean | null;
        groupId?: string;
      }>;
    }
    type HandoffResult =
      | {
          ok: true;
          content: string;
          evidenceIds: readonly string[];
          suggestions: readonly { title: string; description: string }[];
          provider: string;
          model: string;
          latencyMs: number;
        }
      | {
          ok: false;
          errorCode:
            | 'AI_TIMEOUT'
            | 'AI_QUOTA_EXCEEDED'
            | 'AI_PROVIDER_ERROR'
            | 'AI_OUTPUT_INVALID';
          retryable: boolean;
        };
    expectTypeOf<RiskChatProvider['generate']>().toEqualTypeOf<
      (turn: HandoffTurn) => Promise<HandoffResult>
    >();
  });

  it('enforces the UTF-8 byte budget with Unicode history', () => {
    const question = '😀'.repeat(2000);
    const { turn: input } = buildProviderInput(
      question,
      context,
      Array.from({ length: 9 }, () => message(question)),
    );
    expect(input.question).toBe(question);
    expect(input.history).toHaveLength(3);
    expect(
      Buffer.byteLength(JSON.stringify(input), 'utf8'),
    ).toBeLessThanOrEqual(AI_PROMPT_MAX_BYTES);
  });

  it('carries provenance of eligible history and skips failed or unverified assistant text', () => {
    const input = buildProviderInput('new question', context, [
      message('prior question'),
      message('legacy answer without provenance', {
        role: 'ASSISTANT',
        status: 'SUCCESS',
      }),
      message('old failed text', {
        role: 'ASSISTANT',
        status: 'FAILED',
        visibilityKeys: ['failure-provenance'],
      }),
      message('still authorized', {
        role: 'ASSISTANT',
        status: 'SUCCESS',
        visibilityKeys: ['prior-grant'],
      }),
    ]);
    expect(input.turn.history).toEqual([
      { role: 'USER', content: 'prior question' },
      { role: 'ASSISTANT', content: 'still authorized' },
    ]);
    expect(input.visibilityKeys).toEqual(['prior-grant', 'risk-metadata']);
  });

  it('fingerprints projected evidence independently of order and excludes additional runtime fields', () => {
    const a = {
      id: 'a',
      source: 'task',
      field: 'progress',
      value: 30,
      visibilityKey: 'task',
      privateData: 'discard',
    } as const;
    const b = {
      id: 'b',
      source: 'task',
      field: 'remainingHours',
      value: 3,
      visibilityKey: 'task',
    } as const;
    const first = projectContext({ ...context, evidence: [a, b] })!;
    const second = projectContext({ ...context, evidence: [b, a] })!;
    expect(JSON.stringify(first)).not.toContain('privateData');
    expect(contextFingerprint(scope, first)).toBe(
      contextFingerprint(scope, second),
    );
    expect(contextFingerprint(scope, first)).not.toBe(
      contextFingerprint(scope, context),
    );
  });

  it('projects only the agreed provider evidence fields and normalizes null grouping', () => {
    const { turn } = buildProviderInput(
      'Q',
      {
        ...context,
        evidence: [
          {
            id: 'ev-1',
            field: 'progress',
            value: 30,
            source: 'task',
            unit: 'percent',
            groupId: null,
            visibilityKey: 'task',
          },
          {
            id: 'ev-2',
            field: 'availableHours',
            value: 40,
            source: 'evaluation',
            ruleId: 'R09',
            groupId: 'group-1',
            visibilityKey: 'workload',
          },
        ],
      },
      [],
    );
    expect(JSON.parse(JSON.stringify(turn.evidence))).toEqual([
      { id: 'ev-1', field: 'progress', value: 30 },
      { id: 'ev-2', field: 'availableHours', value: 40, groupId: 'group-1' },
    ]);
  });

  it('times out a hung provider and still handles its later rejection', async () => {
    vi.useFakeTimers();
    try {
      let reject!: (error: Error) => void;
      const result = callProvider(
        {
          generate: () =>
            new Promise((_resolve, fail) => {
              reject = fail;
            }),
        },
        {
          question: 'question',
          history: [],
          evidence: [],
        },
      );
      await vi.advanceTimersByTimeAsync(AI_PROVIDER_TIMEOUT_MS);
      await expect(result).resolves.toEqual({
        ok: false,
        errorCode: 'AI_TIMEOUT',
        retryable: true,
      });
      reject(new Error('late provider failure'));
      await Promise.resolve();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
