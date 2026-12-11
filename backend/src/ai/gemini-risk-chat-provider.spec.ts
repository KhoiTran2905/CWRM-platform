import { Logger } from '@nestjs/common';
import type { ProviderTurn } from './ai-provider.port.js';
import { GeminiRiskChatProvider } from './gemini-risk-chat-provider.js';

const testKey = 'synthetic-gemini-fixture-key';
const deadline = '2026-12-10T10:00:00Z';
const turn: ProviderTurn = {
  question: 'Tiến độ và thời hạn hiện tại?',
  history: [],
  evidence: [
    {
      id: 'private-progress-id',
      field: 'progress',
      value: 30,
      groupId: 'private-team-group',
    },
    {
      id: 'private-deadline-id',
      field: 'deadlineAt',
      value: deadline,
      groupId: 'private-team-group',
    },
    {
      id: 'private-hours-id',
      field: 'remainingHours',
      value: 4,
      groupId: 'private-other-group',
    },
  ],
};

const claim = { evidenceId: 'E1', value: 30 };
const invalid = { ok: false, errorCode: 'AI_OUTPUT_INVALID', retryable: false };
const emptySelection = { claims: [], actions: [] };

function geminiReply(parts: unknown[], finishReason = 'STOP') {
  return Response.json({ candidates: [{ finishReason, content: { parts } }] });
}

function structuredReply(reply: unknown) {
  return geminiReply([{ text: JSON.stringify(reply) }]);
}

describe('GeminiRiskChatProvider with controlled HTTP fixtures', () => {
  const fetchImpl = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchImpl.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error('External HTTP is disabled in Gemini adapter tests.');
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function generate(
    input = turn,
    config: { model?: string; timeoutMs?: number } = {},
  ) {
    return new GeminiRiskChatProvider({
      apiKey: testKey,
      fetchImpl,
      ...config,
    }).generate(input);
  }

  it('renders validated claims and a fixed suggestion while returning original evidence IDs', async () => {
    const fixture = JSON.stringify({
      claims: [{ evidenceId: 'E2', value: deadline }, claim],
      actions: ['reviewDeadline'],
    });
    fetchImpl.mockResolvedValue(
      geminiReply([
        { thought: true, text: 'Untrusted reasoning' },
        { text: fixture.slice(0, 20) },
        {
          text: fixture.slice(20),
          thoughtSignature: 'opaque-provider-signature',
        },
      ]),
    );
    expect(await generate()).toMatchObject({
      ok: true,
      content: `Hạn công việc (G1): ${deadline}\nTiến độ (G1): 30%`,
      evidenceIds: ['private-deadline-id', 'private-progress-id'],
      suggestions: [
        {
          title: 'Rà soát thời hạn',
          description:
            'Đối chiếu thời hạn với tiến độ và thống nhất ưu tiên với nhóm.',
        },
      ],
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite',
    });
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
    );
    expect(request).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(new Headers(request?.headers).get('x-goog-api-key')).toBe(testKey);
    expect(request?.body).not.toContain(testKey);
  });

  it.each([
    [
      'unknown alias',
      { claims: [{ ...claim, evidenceId: 'E99' }], actions: [] },
    ],
    [
      'raw ID instead of alias',
      {
        claims: [{ ...claim, evidenceId: 'private-progress-id' }],
        actions: [],
      },
    ],
    ['wrong number', { claims: [{ ...claim, value: 31 }], actions: [] }],
    ['numeric string', { claims: [{ ...claim, value: '30' }], actions: [] }],
    [
      'changed date representation',
      {
        claims: [{ evidenceId: 'E2', value: '2026-12-10T10:00:00.000Z' }],
        actions: [],
      },
    ],
    ['duplicate claim', { claims: [claim, claim], actions: [] }],
    [
      'duplicate action',
      { claims: [claim], actions: ['reviewDeadline', 'reviewDeadline'] },
    ],
    ['unsupported action', { claims: [claim], actions: ['updateTask'] }],
    [
      'inherited property name as action',
      { claims: [claim], actions: ['constructor'] },
    ],
    ['action without evidence', { claims: [], actions: ['reviewDeadline'] }],
    ['extra prose', { ...emptySelection, answer: 'Untrusted provider text' }],
    ['malformed claim', { claims: [{ evidenceId: 'E1' }], actions: [] }],
    ['malformed reply', { claims: [], actions: 'reviewDeadline' }],
  ])('rejects %s as invalid output', async (_name, reply) => {
    fetchImpl.mockResolvedValue(structuredReply(reply));
    expect(await generate()).toEqual(invalid);
  });

  it('accepts fresh progress with historical zero and keeps verified snapshot citations when rendering duplicates', async () => {
    const fresh: ProviderTurn = {
      question: 'Tiến độ hiện tại?',
      history: [
        { role: 'USER', content: 'Tiến độ trước đó?' },
        { role: 'ASSISTANT', content: 'Tiến độ: 0%' },
      ],
      evidence: [
        { id: 'ev-progress', field: 'progress', value: 60 },
        { id: 'task-progress', field: 'progress', value: 60 },
        { id: 'ev-hours', field: 'remainingHours', value: 11.55280194444444 },
      ],
    };
    const claims = [
      { evidenceId: 'E1', value: 60 },
      { evidenceId: 'E2', value: 60 },
      { evidenceId: 'E3', value: 11.55280194444444 },
    ];
    fetchImpl
      .mockResolvedValueOnce(structuredReply({ claims, actions: [] }))
      .mockResolvedValueOnce(
        structuredReply({
          claims: [{ evidenceId: 'E1', value: 0 }],
          actions: [],
        }),
      )
      .mockResolvedValueOnce(
        structuredReply({
          claims: [{ evidenceId: 'E3', value: 11.55 }],
          actions: [],
        }),
      );
    expect(await generate(fresh)).toMatchObject({
      ok: true,
      content: 'Tiến độ: 60%\nThời gian đến hạn: ≈11,55 giờ',
      evidenceIds: ['ev-progress', 'task-progress', 'ev-hours'],
    });
    const diagnostic = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    try {
      expect(await generate(fresh)).toEqual(invalid);
      expect(await generate(fresh)).toEqual(invalid);
      expect(diagnostic.mock.calls).toEqual([
        ['AI_OUTPUT_INVALID VALUE_MISMATCH'],
        ['AI_OUTPUT_INVALID VALUE_MISMATCH'],
      ]);
    } finally {
      diagnostic.mockRestore();
    }
  });

  it('renders a fixed no-evidence response for a valid empty selection', async () => {
    fetchImpl.mockResolvedValue(structuredReply(emptySelection));
    expect(await generate({ ...turn, evidence: [] })).toMatchObject({
      ok: true,
      content: 'Chưa có dữ liệu rủi ro hiện hành đủ để trả lời câu hỏi này.',
      evidenceIds: [],
      suggestions: [],
    });
  });

  it('rejects a missing or blank key without calling fetch', async () => {
    for (const apiKey of [undefined, '  ']) {
      const provider = new GeminiRiskChatProvider({ apiKey, fetchImpl });
      expect(await provider.generate(turn)).toEqual({
        ok: false,
        errorCode: 'AI_PROVIDER_ERROR',
        retryable: false,
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'maps HTTP 429 with Retry-After present=%s',
    async (retryAfter) => {
      const headers = retryAfter ? { 'Retry-After': '15' } : undefined;
      fetchImpl.mockResolvedValue(
        new Response(testKey, { status: 429, headers }),
      );
      expect(await generate()).toEqual({
        ok: false,
        errorCode: 'AI_QUOTA_EXCEEDED',
        retryable: retryAfter,
      });
      expect(fetchImpl).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [401, false],
    [503, true],
  ])(
    'maps HTTP %i to a sanitized provider error',
    async (status, retryable) => {
      fetchImpl.mockResolvedValue(new Response(testKey, { status }));
      expect(await generate()).toEqual({
        ok: false,
        errorCode: 'AI_PROVIDER_ERROR',
        retryable,
      });
    },
  );

  it('aborts the request on timeout', async () => {
    fetchImpl.mockImplementation(
      (_url, request) =>
        new Promise((_resolve, reject) => {
          const signal = request?.signal;
          if (!signal) return reject(new Error('Missing request signal'));
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          });
        }),
    );
    expect(await generate(turn, { timeoutMs: 5 })).toEqual({
      ok: false,
      errorCode: 'AI_TIMEOUT',
      retryable: true,
    });
    expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('sanitizes transport errors without exposing exception details', async () => {
    fetchImpl.mockRejectedValue(new TypeError(testKey));
    expect(await generate()).toEqual({
      ok: false,
      errorCode: 'AI_PROVIDER_ERROR',
      retryable: true,
    });
  });

  it.each([
    [
      'non-STOP response',
      () =>
        geminiReply([{ text: JSON.stringify(emptySelection) }], 'MAX_TOKENS'),
    ],
    ['invalid claim JSON', () => geminiReply([{ text: 'not JSON' }])],
    ['invalid response envelope JSON', () => new Response('not JSON')],
    [
      'mixed text and tool output',
      () =>
        geminiReply([
          { text: JSON.stringify(emptySelection) },
          { functionCall: { name: 'updateTask', args: {} } },
        ]),
    ],
    [
      'non-text part',
      () =>
        geminiReply([{ text: JSON.stringify(emptySelection) }, { text: 12 }]),
    ],
  ] as const)('rejects %s', async (_name, fixture) => {
    fetchImpl.mockResolvedValue(fixture());
    expect(await generate()).toEqual(invalid);
  });

  it('projects only supported data, groups by opaque alias and keeps the input unchanged', async () => {
    const input: ProviderTurn = {
      ...turn,
      history: Array.from({ length: 11 }, (_, index) => ({
        role: index % 2 ? 'ASSISTANT' : 'USER',
        content: `Visible history ${index}`,
      })),
      evidence: [
        ...turn.evidence,
        { id: 'private-status-id', field: 'status', value: 'DONE' },
        { id: 'private-text-id', field: 'progress', value: '30' },
        {
          id: 'private-nonfinite-id',
          field: 'remainingHours',
          value: Infinity,
        },
        {
          id: 'private-invalid-date-id',
          field: 'deadlineAt',
          value: '2026-02-30T10:00:00Z',
        },
        { id: 'private-unapproved-id', field: 'customCount', value: 12 },
      ],
    };
    const original = structuredClone(input);
    fetchImpl.mockResolvedValue(structuredReply(emptySelection));
    expect(
      await generate(input, { model: ' custom-test-model ' }),
    ).toMatchObject({
      ok: true,
      model: 'custom-test-model',
    });
    expect(input).toEqual(original);
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toContain('/custom-test-model:generateContent');
    const body = request?.body;
    if (typeof body !== 'string')
      throw new Error('Expected a JSON request body');
    expect(body).not.toContain('private-');
    const { contents, generationConfig } = JSON.parse(body);
    expect(contents).toHaveLength(1);
    expect(contents[0].role).toBe('user');
    expect(JSON.parse(contents[0].parts[0].text)).toEqual({
      question: turn.question,
      history: input.history.slice(-9),
      evidence: [
        { id: 'E1', field: 'progress', value: 30, unit: '%', group: 'G1' },
        {
          id: 'E2',
          field: 'deadlineAt',
          value: deadline,
          unit: '',
          group: 'G1',
        },
        {
          id: 'E3',
          field: 'remainingHours',
          value: 4,
          unit: ' giờ',
          group: 'G2',
        },
      ],
    });
    expect(generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      maxOutputTokens: 1000,
      responseJsonSchema: {
        properties: { claims: { maxItems: 8 }, actions: { maxItems: 3 } },
      },
    });
  });

  it('accepts eight claims and three suggestions and rejects one beyond either limit', async () => {
    const evidence = Array.from({ length: 9 }, (_, index) => ({
      id: `progress-${index}`,
      field: 'progress',
      value: index,
    }));
    const claims = evidence.map(({ value }, index) => ({
      evidenceId: `E${index + 1}`,
      value,
    }));
    const actions = ['reviewDeadline', 'reviewBlocker', 'reviewWorkload'];
    fetchImpl
      .mockResolvedValueOnce(
        structuredReply({ claims: claims.slice(0, 8), actions }),
      )
      .mockResolvedValueOnce(structuredReply({ claims, actions }))
      .mockResolvedValueOnce(
        structuredReply({
          claims: [claims[0]],
          actions: [...actions, 'requestUpdate'],
        }),
      );
    const input = { ...turn, evidence };
    expect(await generate(input)).toMatchObject({
      ok: true,
      evidenceIds: evidence.slice(0, 8).map(({ id }) => id),
      suggestions: [expect.any(Object), expect.any(Object), expect.any(Object)],
    });
    expect(await generate(input)).toEqual(invalid);
    expect(await generate(input)).toEqual(invalid);
  });
});
