import type {
  AiCallerScope,
  AiContext,
  AiEvidence,
} from './ai-context.port.js';
import { projectContext } from './ai-evidence.js';
import type { RiskChatProvider } from './ai-provider.port.js';
import { AI_PROMPT_MAX_BYTES, AI_PROVIDER_TIMEOUT_MS } from './ai.constants.js';
import {
  buildProviderInput,
  callProvider,
  checkProviderResult,
  contextFingerprint,
  failedResponse,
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
const taskFact = {
  id: 'task-progress',
  provenance: 'TASK_FACT',
  source: 'task',
  field: 'progress',
  value: 30,
  visibilityKey: 'task',
} satisfies AiEvidence;
const snapshotEvidence = {
  ...taskFact,
  id: 'ev-1',
  provenance: 'SNAPSHOT_EVIDENCE',
  value: 35,
  visibilityKey: 'snapshot-scope',
} satisfies AiEvidence;
const validResult = {
  ok: true,
  content: 'Valid claims about progress',
  evidenceIds: [taskFact.id],
  suggestions: [],
  provider: 'fixture',
  model: 'fixture',
  latencyMs: 1,
} as const;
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
      provenance: 'TASK_FACT',
      source: 'task',
      field: 'progress',
      value: 30,
      visibilityKey: 'task',
      privateData: 'discard',
    } as const;
    const b = {
      id: 'b',
      provenance: 'SNAPSHOT_EVIDENCE',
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
    const differentProvenance = projectContext({
      ...context,
      evidence: [{ ...a, provenance: 'SNAPSHOT_EVIDENCE' }, b],
    })!;
    expect(contextFingerprint(scope, differentProvenance)).not.toBe(
      contextFingerprint(scope, first),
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
            provenance: 'SNAPSHOT_EVIDENCE',
            field: 'progress',
            value: 30,
            source: 'task',
            unit: 'percent',
            groupId: null,
            visibilityKey: 'task',
          },
          {
            id: 'ev-2',
            provenance: 'SNAPSHOT_EVIDENCE',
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

  it.each([undefined, 'UNKNOWN'])(
    'excludes evidence with runtime provenance %s',
    (provenance) => {
      const malformed = {
        ...snapshotEvidence,
        provenance,
      } as unknown as AiEvidence;
      const projected = projectContext({
        ...context,
        evidence: [taskFact, malformed],
      })!;
      expect(projected.evidence).toMatchObject([taskFact]);
      expect(
        checkProviderResult(
          { ...validResult, evidenceIds: [taskFact.id, malformed.id] },
          projected,
        ),
      ).toMatchObject({ ok: false, errorCode: 'AI_OUTPUT_INVALID' });
    },
  );

  it('accepts task facts without a snapshot and excludes inconsistent snapshot evidence', () => {
    const projected = projectContext({
      ...context,
      snapshotId: null,
      evidence: [taskFact, snapshotEvidence],
    })!;
    expect(projected).toMatchObject({
      snapshotId: null,
      riskLevel: null,
      evidence: [taskFact],
    });
    expect(checkProviderResult(validResult, projected)).toMatchObject({
      ok: true,
      evidenceIds: [taskFact.id],
      evidenceRefs: [],
    });
    expect(
      checkProviderResult(
        { ...validResult, evidenceIds: [snapshotEvidence.id] },
        projected,
      ),
    ).toMatchObject({ ok: false, errorCode: 'AI_OUTPUT_INVALID' });
  });

  it('validates the whole selection and cites only snapshot provenance, regardless of source', () => {
    const authorized = projectContext({
      ...context,
      evidence: [taskFact, snapshotEvidence],
    })!;
    expect(
      checkProviderResult(
        {
          ...validResult,
          evidenceIds: [taskFact.id, snapshotEvidence.id],
        },
        authorized,
      ),
    ).toMatchObject({
      ok: true,
      content: validResult.content,
      evidenceIds: [taskFact.id, snapshotEvidence.id],
      evidenceRefs: [
        { snapshotId: context.snapshotId, evidenceId: snapshotEvidence.id },
      ],
    });
    expect(
      checkProviderResult(
        {
          ...validResult,
          evidenceIds: [taskFact.id, 'excluded-id'],
        },
        authorized,
      ),
    ).toMatchObject({ ok: false, errorCode: 'AI_OUTPUT_INVALID' });
    expect(
      checkProviderResult(
        { ...validResult, evidenceIds: [taskFact.id, taskFact.id] },
        authorized,
      ),
    ).toMatchObject({ ok: true, evidenceIds: [taskFact.id], evidenceRefs: [] });
    expect(
      projectContext({
        ...context,
        evidence: [taskFact, { ...snapshotEvidence, id: taskFact.id }],
      }),
    ).toBeNull();
  });

  it('filters provenance before applying the failure fallback item limit', () => {
    const evidence = [
      ...Array.from({ length: 6 }, (_, i) => ({
        ...taskFact,
        id: `direct-${i}`,
      })),
      snapshotEvidence,
    ];
    const failure = message('', {
      role: 'ASSISTANT',
      status: 'FAILED',
      errorCode: 'AI_PROVIDER_ERROR',
      retryable: true,
    });
    expect(failedResponse(failure, { ...context, evidence }).details).toEqual({
      retryable: true,
      messageId: failure.id,
      fallbackExplanation: 'Dữ kiện hiện hành: progress = 35.',
    });
  });

  it.each([
    [39.99945666666667, '40'],
    [11.7615825, '11,76'],
    [12.5, '12,5'],
  ])('formats %s hours only in the failure fallback', (hours, displayHours) => {
    const failure = message('', {
      role: 'ASSISTANT',
      status: 'FAILED',
      errorCode: 'AI_PROVIDER_ERROR',
      retryable: true,
    });
    const current = {
      ...context,
      evidence: [
        { ...snapshotEvidence, value: 35.12345, unit: 'percent' },
        {
          ...snapshotEvidence,
          id: 'snapshot-hours',
          field: 'remainingHours',
          value: hours,
          unit: 'hours',
        },
      ],
    };
    expect(failedResponse(failure, current).details).toEqual({
      retryable: true,
      messageId: failure.id,
      fallbackExplanation: `Dữ kiện hiện hành: progress = 35.12345 percent; remainingHours = ${displayHours} hours.`,
    });
    expect(current.evidence[1].value).toBe(hours);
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
