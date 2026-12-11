import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import type { App } from 'supertest/types.js';
import {
  AI_ASSIGNMENT_ACCESS,
  AI_CONTEXT,
  type AiAssignmentAccessPort,
  type AiContext,
  type AiContextPort,
} from '../src/ai/ai-context.port.js';
import {
  AI_PROCESSING_LEASE_MS,
  AI_THREAD_TTL_MS,
} from '../src/ai/ai.constants.js';
import {
  AI_PROVIDER,
  type ProviderResult,
  type RiskChatProvider,
} from '../src/ai/ai-provider.port.js';
import { AiRetentionService } from '../src/ai/ai-retention.service.js';
import { GeminiRiskChatProvider } from '../src/ai/gemini-risk-chat-provider.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Clock } from '../src/common/clock.js';
import { validateEnv } from '../src/config/env.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { clearPublicTables } from './int-test-helpers.js';
import {
  addToTeam,
  api,
  createTeam,
  createWorkspace,
  joinWorkspace,
  user,
  type TestUser,
} from './wp014b-helpers.js';

const START = new Date('2026-12-06T00:00:00.000Z');
const snapshotId = randomUUID();
const taskVisibility = 'task:metadata';
const progressVisibility = 'task:progress';
const managerVisibility = 'workload:manager-scope';
const authorizedEvidence = {
  id: 'visible-progress',
  provenance: 'SNAPSHOT_EVIDENCE',
  source: 'task',
  field: 'progress',
  value: 30,
  unit: 'percent',
  visibilityKey: progressVisibility,
} as const;
const defaultContext: AiContext = {
  snapshotId,
  riskLevel: 'LOW',
  visibilityKey: taskVisibility,
  evidence: [authorizedEvidence],
};

const success: ProviderResult = {
  ok: true,
  content: 'Tiến độ hiện là 30%.',
  evidenceIds: [authorizedEvidence.id],
  suggestions: [
    { title: 'Rà soát', description: 'Rà soát phần việc còn lại.' },
  ],
  provider: 'test-provider',
  model: 'test-model',
  latencyMs: 4,
};

const quota: ProviderResult = {
  ok: false,
  errorCode: 'AI_QUOTA_EXCEEDED',
  retryable: false,
};
const timeout: ProviderResult = {
  ok: false,
  errorCode: 'AI_TIMEOUT',
  retryable: true,
};
const gateway: ProviderResult = {
  ok: false,
  errorCode: 'AI_PROVIDER_ERROR',
  retryable: true,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe('WP-040A · AI HTTP API and PostgreSQL persistence', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let manager: TestUser;
  let member: TestUser;
  let outsider: TestUser;
  let workspaceId: string;
  let taskId: string;
  let now = START;
  let context: AiContext | null;
  const responsible = new Set<string>();
  const visibility = new Set<string>();
  const generate = vi.fn<RiskChatProvider['generate']>();
  const isActiveResponsible =
    vi.fn<AiAssignmentAccessPort['isActiveResponsible']>();
  const readCurrent = vi.fn<AiContextPort['readCurrent']>();
  const readVisibleKeys = vi.fn<AiContextPort['readVisibleKeys']>();

  async function startApp(): Promise<INestApplication<App>> {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Clock)
      .useValue({ now: () => now })
      .overrideProvider(AI_PROVIDER)
      .useValue({ generate })
      .overrideProvider(AI_ASSIGNMENT_ACCESS)
      .useValue({ isActiveResponsible })
      .overrideProvider(AI_CONTEXT)
      .useValue({ readCurrent, readVisibleKeys })
      .compile();
    const instance = module.createNestApplication<INestApplication<App>>();
    configureApp(instance, validateEnv(process.env));
    await instance.init();
    return instance;
  }

  beforeAll(async () => {
    app = await startApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await clearPublicTables(prisma);
    now = START;
    responsible.clear();
    context = defaultContext;
    visibility.clear();
    visibility
      .add(taskVisibility)
      .add(progressVisibility)
      .add(managerVisibility);
    generate.mockReset().mockResolvedValue(success);
    isActiveResponsible
      .mockReset()
      .mockImplementation(async (_tx, scope) => responsible.has(scope.userId));
    readCurrent.mockReset().mockImplementation(async () => context);
    readVisibleKeys
      .mockReset()
      .mockImplementation(async (_tx, scope, keys) =>
        keys.filter(
          (key) =>
            visibility.has(key) &&
            (key !== managerVisibility || scope.role === 'MANAGER'),
        ),
      );
    manager = await user(app, 'ai-manager@example.com', 'Manager');
    member = await user(app, 'ai-member@example.com', 'Member');
    outsider = await user(app, 'ai-outsider@example.com', 'Outsider');
    workspaceId = await createWorkspace(app, manager);
    await joinWorkspace(app, manager, member, workspaceId);
    const teamId = await createTeam(app, manager, workspaceId, 'AI team');
    await addToTeam(app, manager, teamId, manager);
    await addToTeam(app, manager, teamId, member);
    const created = await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title: 'Risk task',
        accountableUserId: manager.id,
        priority: 'LOW',
        deadlineAt: '2026-12-10T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople: 2,
        assignmentMode: 'DIRECT',
      })
      .expect(201);
    taskId = created.body.id as string;
  });

  afterAll(async () => {
    await app?.close();
  });

  function url() {
    return `/tasks/${taskId}/ai-thread`;
  }

  function send(
    caller = manager,
    clientMessageId: string = randomUUID(),
    content = 'Cần làm gì?',
  ) {
    return api(app, caller)
      .post(`${url()}/messages`)
      .send({ content, clientMessageId });
  }

  function startTurn(clientMessageId = randomUUID(), caller = manager) {
    const entered = deferred<void>();
    const output = deferred<ProviderResult>();
    generate.mockImplementationOnce(() => {
      entered.resolve(undefined);
      return output.promise;
    });
    const response = send(caller, clientMessageId).then((result) => result);
    return { entered: entered.promise, output, response };
  }

  it('GET empty, DELETE idempotent, JWT and task visibility enforced', async () => {
    await api(app, outsider).get(url()).expect(404);
    await api(app, member).get(url()).expect(403);
    await api(app, manager).get(url()).unset('Authorization').expect(401);
    const empty = await api(app, manager).get(url()).expect(200);
    expect(empty.body).toEqual({
      thread: {
        id: null,
        messageCount: 0,
        lastMessageAt: null,
        expiresAt: null,
        processing: false,
      },
      messages: [],
    });
    await api(app, manager).delete(url()).expect(204);
    expect(await prisma.aiThread.count()).toBe(0);
    expect(readCurrent).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('denies Member without Assignment and fails closed when Risk Context returns null', async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_CONTEXT)
      .useValue({
        readCurrent: async () => null,
        readVisibleKeys: async () => [],
      } satisfies AiContextPort)
      .compile();
    const productionApp =
      fixture.createNestApplication<INestApplication<App>>();
    configureApp(productionApp, validateEnv(process.env));
    await productionApp.init();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      await api(productionApp, member).get(url()).expect(403);
      await api(productionApp, member)
        .post(`${url()}/messages`)
        .send({ content: 'Question', clientMessageId: randomUUID() })
        .expect(403);
      await api(productionApp, manager).get(url()).expect(200);
      const denied = await api(productionApp, manager)
        .post(`${url()}/messages`)
        .send({ content: 'Question', clientMessageId: randomUUID() })
        .expect(422);
      expect(denied.body.error.code).toBe('AI_CONTEXT_UNAVAILABLE');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(await prisma.aiThread.count()).toBe(0);
      expect(await prisma.aiMessage.count()).toBe(0);
    } finally {
      fetchSpy.mockRestore();
      await productionApp.close();
    }
  });

  it('isolates Manager and active R on a LOW-risk task and deletes only caller history', async () => {
    responsible.add(member.id);
    const taskBefore = await prisma.task.findUniqueOrThrow({
      where: { id: taskId },
    });
    const auditBefore = await prisma.auditLog.count();
    const clientMessageId = randomUUID();
    const r = await send(member, clientMessageId, 'Question by R').expect(200);
    expect(r.body.assistantMessage.context).toEqual({
      taskVersion: 1,
      snapshotId,
      riskLevel: 'LOW',
    });
    const empty = await api(app, manager).get(url()).expect(200);
    expect(empty.body.messages).toEqual([]);
    const m = await send(
      manager,
      clientMessageId,
      'Question by Manager',
    ).expect(200);
    expect(r.body.thread.id).not.toBe(m.body.thread.id);
    await expect(
      prisma.aiThread.create({
        data: { workspaceId, taskId, userId: member.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await api(app, manager).delete(url()).expect(204);
    expect(await prisma.aiMessage.count()).toBe(2);
    responsible.delete(member.id);
    await api(app, member).get(url()).expect(403);
    await api(app, member).delete(url()).expect(403);
    expect(await prisma.aiThread.count()).toBe(1);
    responsible.add(member.id);
    const history = await api(app, member).get(url()).expect(200);
    expect(
      history.body.messages.map(
        ({ role, content }: { role: string; content: string }) => [
          role,
          content,
        ],
      ),
    ).toEqual([
      ['USER', 'Question by R'],
      ['ASSISTANT', success.content],
    ]);
    expect(
      await prisma.task.findUniqueOrThrow({ where: { id: taskId } }),
    ).toEqual(taskBefore);
    expect(await prisma.auditLog.count()).toBe(auditBefore);
  });

  it('validates body, UUID and Unicode length and rejects caller-supplied threadId', async () => {
    const path = `${url()}/messages`;
    for (const invalid of [
      { content: '', clientMessageId: randomUUID() },
      { content: 'a'.repeat(2001), clientMessageId: randomUUID() },
      { content: 1, clientMessageId: randomUUID() },
      { content: 'a\u0000b', clientMessageId: randomUUID() },
      { content: 'ok', clientMessageId: 'not-uuid' },
      { content: 'ok', clientMessageId: randomUUID(), threadId: randomUUID() },
    ]) {
      const rejected = await api(app, manager)
        .post(path)
        .send(invalid)
        .expect(400);
      expect(rejected.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(generate).not.toHaveBeenCalled();
    await send(manager, randomUUID(), '😀'.repeat(2000)).expect(200);
  });

  it('persists SUCCESS, replays the original response and never refreshes TTL on GET or replay', async () => {
    const id = randomUUID();
    const initial = await send(manager, id).expect(200);
    const body = initial.body;
    expect(body.userMessage.status).toBeNull();
    expect(body.assistantMessage).toMatchObject({
      status: 'SUCCESS',
      evidenceRefs: [{ snapshotId, evidenceId: authorizedEvidence.id }],
    });
    expect(body.thread).toMatchObject({
      messageCount: 2,
      lastMessageAt: START.toISOString(),
      expiresAt: new Date(START.getTime() + AI_THREAD_TTL_MS).toISOString(),
      processing: false,
    });
    now = new Date(START.getTime() + 1000);
    await send().expect(200);
    const beforeGet = await prisma.aiThread.findUniqueOrThrow({
      where: { id: body.thread.id },
    });
    const replay = await send(
      manager,
      id.toUpperCase(),
      'Changed retry body',
    ).expect(200);
    expect(replay.body).toEqual(body);
    const history = await api(app, manager).get(url()).expect(200);
    expect(history.body.thread.messageCount).toBe(4);
    expect(
      await prisma.aiThread.findUniqueOrThrow({
        where: { id: body.thread.id },
      }),
    ).toEqual(beforeGet);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('persists FAILED pairing, replays the same failure with current filtered fallback and retries with new ID', async () => {
    responsible.add(member.id);
    generate.mockResolvedValueOnce(quota);
    const id = randomUUID();
    const original = await send(member, id).expect(503);
    const details = original.body.error.details;
    expect(original.body.error.code).toBe('AI_QUOTA_EXCEEDED');
    expect(details).toEqual({
      retryable: false,
      messageId: expect.any(String),
      fallbackExplanation: expect.stringContaining('progress = 30'),
    });
    const stored = await prisma.aiMessage.findMany({
      where: { clientMessageId: id },
      orderBy: { role: 'asc' },
    });
    expect(stored).toMatchObject([
      { role: 'USER', status: null },
      {
        id: details.messageId,
        role: 'ASSISTANT',
        status: 'FAILED',
        errorCode: 'AI_QUOTA_EXCEEDED',
        content: '',
      },
    ]);
    expect(generate.mock.calls[0][0].evidence).toEqual([
      expect.objectContaining({ id: authorizedEvidence.id, value: 30 }),
    ]);
    expect(JSON.stringify(stored)).not.toContain(authorizedEvidence.id);
    expect((await send(member, id).expect(503)).body).toEqual(original.body);
    context = { ...defaultContext, evidence: [] };
    const replay = await send(member, id).expect(503);
    expect(replay.body.error.details).toEqual({
      ...details,
      fallbackExplanation: null,
    });
    expect(generate).toHaveBeenCalledOnce();
    generate.mockResolvedValueOnce({ ...success, evidenceIds: [] });
    await send(member).expect(200);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('returns 502 for invalid refs and for provider exceptions, with null fallback when no snapshot', async () => {
    generate.mockResolvedValueOnce({
      ...success,
      evidenceIds: ['outside-snapshot'],
    });
    const bad = await send().expect(502);
    expect(bad.body.error).toMatchObject({
      code: 'AI_OUTPUT_INVALID',
      details: { retryable: true, messageId: expect.any(String) },
    });
    context = {
      ...defaultContext,
      snapshotId: null,
      riskLevel: null,
      evidence: [],
    };
    generate.mockRejectedValueOnce(new Error('internal provider payload'));
    const thrown = await send().expect(502);
    expect(thrown.body.error).toMatchObject({
      code: 'AI_PROVIDER_ERROR',
      details: { retryable: true, fallbackExplanation: null },
    });
    expect(JSON.stringify(thrown.body)).not.toContain(
      'internal provider payload',
    );
    expect(
      await prisma.aiThread.count({ where: { processingStartedAt: null } }),
    ).toBe(1);
    expect(await prisma.aiMessage.count()).toBe(4);
  });

  it('masks Manager history after a downgrade to active R and restores the original replay with permission', async () => {
    const privateFact = {
      ...authorizedEvidence,
      id: 'ev-private',
      field: 'availableHours',
      value: 73,
      ruleId: 'R09',
      visibilityKey: managerVisibility,
    } as const;
    context = {
      ...defaultContext,
      visibilityKey: managerVisibility,
      evidence: [privateFact],
    };
    const id = randomUUID();
    generate.mockResolvedValueOnce({
      ...success,
      content: 'Privileged result 73',
      evidenceIds: [privateFact.id],
    });
    const original = await send(manager, id).expect(200);
    const failedId = randomUUID();
    generate.mockResolvedValueOnce(gateway);
    const failed = await send(manager, failedId).expect(502);
    const originalThread = await prisma.aiThread.findUniqueOrThrow({
      where: { id: original.body.thread.id },
    });
    const membershipKey = {
      workspaceId_userId: { workspaceId, userId: manager.id },
    };
    await prisma.workspaceMembership.update({
      where: membershipKey,
      data: { role: 'MEMBER' },
    });
    responsible.add(manager.id);
    context = defaultContext;

    const masked = await api(app, manager).get(url()).expect(200);
    expect(masked.body.messages[1]).toEqual({
      id: original.body.assistantMessage.id,
      role: 'ASSISTANT',
      status: 'SUCCESS',
      createdAt: START.toISOString(),
      content: '',
      errorCode: null,
    });
    expect(masked.body.messages[3]).toEqual({
      id: failed.body.error.details.messageId,
      role: 'ASSISTANT',
      status: 'FAILED',
      createdAt: START.toISOString(),
      content: '',
      errorCode: 'AI_PROVIDER_ERROR',
    });
    expect((await send(manager, id).expect(403)).body.error).toMatchObject({
      code: 'FORBIDDEN',
      details: {},
    });
    const failureReplay = await send(manager, failedId).expect(502);
    expect(failureReplay.body.error.details).toEqual({
      retryable: true,
      messageId: failed.body.error.details.messageId,
      fallbackExplanation: 'Dữ kiện hiện hành: progress = 30 percent.',
    });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(
      await prisma.aiThread.findUniqueOrThrow({
        where: { id: originalThread.id },
      }),
    ).toEqual(originalThread);
    expect(
      await prisma.aiMessage.findUniqueOrThrow({
        where: { id: original.body.assistantMessage.id },
      }),
    ).toMatchObject({ content: 'Privileged result 73', status: 'SUCCESS' });

    await send(manager).expect(200);
    expect(
      generate.mock.lastCall?.[0].history.every(({ role }) => role === 'USER'),
    ).toBe(true);
    await prisma.workspaceMembership.update({
      where: membershipKey,
      data: { role: 'MANAGER' },
    });
    context = null;
    expect((await send(manager, id).expect(200)).body).toEqual(original.body);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('propagates the visibility of every prompt fact and inherited answer, even without provider citations', async () => {
    const privateFact = {
      ...authorizedEvidence,
      id: 'ev-extra',
      field: 'availableHours',
      value: 73,
      visibilityKey: managerVisibility,
    } as const;
    context = {
      ...defaultContext,
      evidence: [authorizedEvidence, privateFact],
    };
    const firstId = randomUUID();
    await send(manager, firstId).expect(200);
    context = defaultContext;
    const secondId = randomUUID();
    const inherited = await send(manager, secondId).expect(200);
    expect(generate.mock.lastCall?.[0].history).toContainEqual({
      role: 'ASSISTANT',
      content: success.content,
    });
    expect(
      await prisma.aiMessage.findUniqueOrThrow({
        where: { id: inherited.body.assistantMessage.id },
      }),
    ).toMatchObject({
      visibilityKeys: expect.arrayContaining([managerVisibility]),
    });

    const pending = startTurn();
    await pending.entered;
    visibility.delete(managerVisibility);
    pending.output.resolve(success);
    expect((await pending.response).body.error).toMatchObject({
      code: 'AI_CONTEXT_CHANGED',
      details: {},
    });
    const masked = await api(app, manager).get(url()).expect(200);
    expect(masked.body.messages).toHaveLength(4);
    expect(masked.body.messages[1].content).toBe('');
    expect(masked.body.messages[3].content).toBe('');
    await send(manager, firstId).expect(403);
    await send(manager, secondId).expect(403);
    await send().expect(200);
    expect(
      generate.mock.lastCall?.[0].history.every(({ role }) => role === 'USER'),
    ).toBe(true);
  });

  it('keeps historical grants and multi-turn history across ordinary progress, deadline and snapshot changes', async () => {
    const requestId = randomUUID();
    const original = await send(manager, requestId).expect(200);
    await prisma.task.update({
      where: { id: taskId },
      data: {
        version: { increment: 1 },
        progress: 45,
        deadlineAt: new Date('2026-12-15T10:00:00Z'),
      },
    });
    const newFact = { ...authorizedEvidence, id: 'ev-new-snapshot', value: 45 };
    context = {
      ...defaultContext,
      snapshotId: randomUUID(),
      evidence: [newFact],
    };
    expect((await send(manager, requestId).expect(200)).body).toEqual(
      original.body,
    );
    generate.mockResolvedValueOnce({ ...success, evidenceIds: [newFact.id] });
    await send().expect(200);
    expect(generate.mock.lastCall?.[0].history).toContainEqual({
      role: 'ASSISTANT',
      content: success.content,
    });
    expect(generate.mock.lastCall?.[0].evidence).toEqual([
      { id: newFact.id, field: 'progress', value: 45, groupId: undefined },
    ]);
  });

  it('keeps the 0% answer visible while validating a new 60% snapshot and rejecting stale output', async () => {
    const oldEvidence = { ...authorizedEvidence, value: 0 };
    context = { ...defaultContext, evidence: [oldEvidence] };
    const fetchImpl = vi.fn<typeof fetch>();
    const reply = (claims: Array<{ evidenceId: string; value: number }>) =>
      Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [{ text: JSON.stringify({ claims, actions: [] }) }],
            },
          },
        ],
      });
    fetchImpl
      .mockResolvedValueOnce(reply([{ evidenceId: 'E1', value: 0 }]))
      .mockResolvedValueOnce(
        reply([
          { evidenceId: 'E1', value: 60 },
          { evidenceId: 'E2', value: 60 },
        ]),
      )
      .mockResolvedValueOnce(reply([{ evidenceId: 'E1', value: 0 }]));
    const adapter = new GeminiRiskChatProvider({
      apiKey: 'fixture-only',
      fetchImpl,
    });
    generate.mockImplementation((turn) => adapter.generate(turn));

    await send(member).expect(403);
    await api(app, member).get(url()).expect(403);
    expect(fetchImpl).not.toHaveBeenCalled();
    responsible.add(member.id);
    const firstId = randomUUID();
    const first = await send(member, firstId).expect(200);
    expect(first.body.assistantMessage.content).toBe('Tiến độ: 0%');

    await prisma.task.update({
      where: { id: taskId },
      data: {
        version: { increment: 1 },
        status: 'IN_PROGRESS',
        currentInProgressSince: now,
        progress: 60,
      },
    });
    const currentSnapshotId = randomUUID();
    const freshFact = {
      ...authorizedEvidence,
      id: 'ev-fresh-progress',
      value: 60,
    };
    context = {
      ...defaultContext,
      snapshotId: currentSnapshotId,
      evidence: [
        freshFact,
        { ...freshFact, id: 'task-progress', provenance: 'TASK_FACT' },
      ],
    };

    const managerView = await api(app, manager).get(url()).expect(200);
    expect(managerView.body.messages).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const second = await send(member).expect(200);
    expect(second.body.assistantMessage).toMatchObject({
      content: 'Tiến độ: 60%',
      evidenceRefs: [
        { snapshotId: currentSnapshotId, evidenceId: freshFact.id },
      ],
    });
    expect(generate.mock.lastCall?.[0].history).toContainEqual({
      role: 'ASSISTANT',
      content: 'Tiến độ: 0%',
    });

    const rejected = await send(member).expect(502);
    expect(rejected.body.error).toMatchObject({
      code: 'AI_OUTPUT_INVALID',
      details: { retryable: false, messageId: expect.any(String) },
    });
    expect((await send(member, firstId).expect(200)).body).toEqual(first.body);
    const history = await api(app, member).get(url()).expect(200);
    expect(
      history.body.messages.filter(
        ({ role }: { role: string }) => role === 'ASSISTANT',
      ),
    ).toMatchObject([
      { status: 'SUCCESS', content: 'Tiến độ: 0%' },
      { status: 'SUCCESS', content: 'Tiến độ: 60%' },
      { status: 'FAILED', content: '', errorCode: 'AI_OUTPUT_INVALID' },
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('masks legacy assistant rows with no proof and denies their replay without refreshing TTL', async () => {
    const requestId = randomUUID();
    const submitted = await send(manager, requestId).expect(200);
    const id = submitted.body.assistantMessage.id as string;
    await prisma.$executeRaw`UPDATE ai_messages SET visibility_keys = NULL WHERE id = ${id}::uuid`;
    context = null;
    const masked = await api(app, manager).get(url()).expect(200);
    expect(masked.body.messages[1]).toMatchObject({
      id,
      status: 'SUCCESS',
      content: '',
    });
    expect(masked.body.messages[1].context).toBeUndefined();
    expect(masked.body.thread.expiresAt).toBe(submitted.body.thread.expiresAt);
    await send(manager, requestId).expect(403);
    expect(generate).toHaveBeenCalledOnce();
    expect(
      await prisma.aiMessage.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ content: success.content });
  });

  it('drops unsafe evidence values and ignores metadata or diagnostics in fallback', async () => {
    responsible.add(member.id);
    context = {
      ...defaultContext,
      evidence: [
        {
          ...authorizedEvidence,
          unit: 'untrusted-unit',
          ruleId: 'private-rule',
        },
        {
          ...authorizedEvidence,
          id: 'ev-text',
          field: 'description',
          value: 'free-form-secret',
        },
        {
          ...authorizedEvidence,
          id: 'ev-user',
          field: 'subjectUserId',
          value: manager.id,
        },
        {
          ...authorizedEvidence,
          id: 'ev-manager-workload',
          field: 'availableHours',
          value: 73,
          visibilityKey: managerVisibility,
        },
        {
          ...authorizedEvidence,
          id: 'ev-date',
          field: 'deadlineAt',
          value: 'secret-deadline-diagnostics',
        },
        { ...authorizedEvidence, id: 'ev-range', value: 101 },
        {
          ...authorizedEvidence,
          id: 'ev-infinity',
          field: 'availableHours',
          value: Infinity,
        },
        {
          ...authorizedEvidence,
          id: 'ev-enum',
          field: 'priority',
          value: 'private-name',
        },
      ],
    };
    generate.mockRejectedValueOnce(new Error('provider diagnostics secret'));
    const failed = await send(member).expect(502);
    expect(failed.body.error.details.fallbackExplanation).toBe(
      'Dữ kiện hiện hành: progress = 30.',
    );
    expect(generate.mock.lastCall?.[0].evidence).toEqual([
      {
        id: authorizedEvidence.id,
        field: 'progress',
        value: 30,
        groupId: undefined,
      },
    ]);
  });

  it('does not call provider or create a row without context or when context exceeds the byte budget', async () => {
    context = null;
    const absent = await send().expect(422);
    expect(absent.body.error.code).toBe('AI_CONTEXT_UNAVAILABLE');
    context = {
      ...defaultContext,
      evidence: Array.from({ length: 600 }, (_, i) => ({
        ...authorizedEvidence,
        id: `ev-${i}`,
        groupId: `group-${i}`,
      })),
    };
    await send().expect(422);
    expect(generate).not.toHaveBeenCalled();
    expect(await prisma.aiThread.count()).toBe(0);
  });

  it('claims a single database turn under a same-ID and different-ID race', async () => {
    const id = randomUUID();
    const pending = startTurn(id);
    await pending.entered;
    try {
      expect(
        (await api(app, manager).get(url()).expect(200)).body.thread.processing,
      ).toBe(true);
      for (const concurrent of await Promise.all([send(manager, id), send()])) {
        expect(concurrent.status).toBe(409);
        expect(concurrent.body.error.code).toBe('AI_TURN_IN_PROGRESS');
      }
    } finally {
      pending.output.resolve(success);
    }
    const initial = await pending.response;
    expect(initial.status).toBe(200);
    expect((await send(manager, id).expect(200)).body).toEqual(initial.body);
    expect(generate).toHaveBeenCalledOnce();
    expect(await prisma.aiMessage.count()).toBe(2);
    expect(await prisma.aiThread.count()).toBe(1);
  });

  it('prunes complete old pairs to 50, orders ties and limits history to 9 plus the new question', async () => {
    const prunedId = randomUUID();
    await send(manager, prunedId, 'turn-0').expect(200);
    for (let turn = 1; turn <= 26; turn++) {
      await send(manager, randomUUID(), `turn-${turn}`).expect(200);
    }
    const history = await api(app, manager).get(url()).expect(200);
    expect(history.body.thread.messageCount).toBe(50);
    expect(
      history.body.messages
        .slice(0, 2)
        .map(({ role, content }: { role: string; content: string }) => [
          role,
          content,
        ]),
    ).toEqual([
      ['USER', 'turn-2'],
      ['ASSISTANT', success.content],
    ]);
    const last = generate.mock.lastCall![0];
    expect(last.history).toHaveLength(9);
    expect(last.history.at(-2)?.content).toBe('turn-25');
    expect(last.question).toBe('turn-26');
    await send(manager, prunedId).expect(200);
    expect(generate).toHaveBeenCalledTimes(28);
  });

  it('keeps a thread through day 90 and cascades expiry without GET extending it', async () => {
    const posted = await send().expect(200);
    const retention = app.get(AiRetentionService);
    now = new Date(START.getTime() + AI_THREAD_TTL_MS - 1);
    expect(await retention.purgeExpired()).toBe(0);
    expect(
      (await api(app, manager).get(url()).expect(200)).body.thread.id,
    ).toBe(posted.body.thread.id);
    now = new Date(now.getTime() + 1);
    expect(
      (await api(app, manager).get(url()).expect(200)).body.thread.id,
    ).toBeNull();
    expect(await retention.purgeExpired()).toBe(1);
    expect(await prisma.aiMessage.count()).toBe(0);
  });

  it('sweeps expired threads and expired empty leases on application startup', async () => {
    const posted = await send().expect(200);
    now = new Date(START.getTime() + AI_THREAD_TTL_MS);
    await prisma.aiThread.update({
      where: { id: posted.body.thread.id },
      data: { processingStartedAt: now },
    });
    const abandoned = await prisma.aiThread.create({
      data: {
        workspaceId,
        taskId,
        userId: member.id,
        processingStartedAt: new Date(now.getTime() - AI_PROCESSING_LEASE_MS),
      },
    });
    const live = await prisma.aiThread.create({
      data: {
        workspaceId,
        taskId,
        userId: outsider.id,
        processingStartedAt: new Date(
          now.getTime() - AI_PROCESSING_LEASE_MS + 1,
        ),
      },
    });
    const restarted = await startApp();
    try {
      expect(await prisma.aiThread.findMany({ select: { id: true } })).toEqual([
        { id: live.id },
      ]);
      expect(
        await prisma.aiThread.findUnique({ where: { id: abandoned.id } }),
      ).toBeNull();
      expect(await prisma.aiMessage.count()).toBe(0);
    } finally {
      await restarted.close();
    }
  });

  it('does not write into a deleted and recreated thread after provider returns', async () => {
    const pending = startTurn();
    await pending.entered;
    try {
      await api(app, manager).delete(url()).expect(204);
      expect(await prisma.aiThread.count()).toBe(0);
      await send().expect(200);
    } finally {
      pending.output.resolve(success);
    }
    expect((await pending.response).body.error.code).toBe('AI_CONTEXT_CHANGED');
    expect(await prisma.aiMessage.count()).toBe(2);
    expect(await prisma.aiThread.count()).toBe(1);
  });

  it('fences off an old lease and leaves the replacement lease intact', async () => {
    const first = startTurn();
    await first.entered;
    now = new Date(now.getTime() + AI_PROCESSING_LEASE_MS);
    const replacement = startTurn();
    await replacement.entered;
    try {
      first.output.resolve(success);
      expect((await first.response).status).toBe(409);
      expect((await send()).status).toBe(409);
    } finally {
      replacement.output.resolve(success);
    }
    expect((await replacement.response).status).toBe(200);
    expect(await prisma.aiMessage.count()).toBe(2);
  });

  it('does not resurrect a thread removed by retention during a provider call', async () => {
    await send().expect(200);
    now = new Date(START.getTime() + AI_THREAD_TTL_MS - 1);
    const pending = startTurn();
    await pending.entered;
    try {
      now = new Date(now.getTime() + 1);
      expect(await app.get(AiRetentionService).purgeExpired()).toBe(1);
    } finally {
      pending.output.resolve(success);
    }
    expect((await pending.response).status).toBe(409);
    expect(await prisma.aiThread.count()).toBe(0);
    expect(await prisma.aiMessage.count()).toBe(0);
  });

  describe.each([
    ['success', success],
    ['gateway failure', gateway],
    ['timeout', timeout],
    ['exception', null],
  ] as const)('post-provider %s', (_name, providerResult) => {
    function settle(output: ReturnType<typeof deferred<ProviderResult>>) {
      if (providerResult) output.resolve(providerResult);
      else output.reject(new Error('provider exception payload'));
    }

    it('returns 403 after ACL revocation, releases processing and withholds fallback', async () => {
      responsible.add(member.id);
      await send(member).expect(200);
      const pending = startTurn(randomUUID(), member);
      await pending.entered;
      try {
        await prisma.workspaceMembership.update({
          where: { workspaceId_userId: { workspaceId, userId: member.id } },
          data: { status: 'INACTIVE' },
        });
      } finally {
        settle(pending.output);
      }
      const response = await pending.response;
      expect(response.status).toBe(403);
      expect(response.body.error).toMatchObject({
        code: 'FORBIDDEN',
        details: {},
      });
      expect(await prisma.aiMessage.count()).toBe(2);
      expect(
        await prisma.aiThread.count({ where: { processingStartedAt: null } }),
      ).toBe(1);
    });

    it('returns 409 for evidence-only changes, withholds fallback, and permits reuse of the ID', async () => {
      const id = randomUUID();
      const pending = startTurn(id);
      await pending.entered;
      context = { ...defaultContext, evidence: [] };
      settle(pending.output);
      const response = await pending.response;
      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        code: 'AI_CONTEXT_CHANGED',
        details: {},
      });
      expect(await prisma.aiMessage.count()).toBe(0);
      expect(
        await prisma.aiThread.count({
          where: { processingStartedAt: { not: null } },
        }),
      ).toBe(0);
      generate.mockResolvedValueOnce({ ...success, evidenceIds: [] });
      await send(manager, id).expect(200);
      expect(generate).toHaveBeenCalledTimes(2);
    });
  });

  it('observes a real committed Task version change during provider execution', async () => {
    const pending = startTurn();
    await pending.entered;
    try {
      await prisma.task.update({
        where: { id: taskId },
        data: { version: { increment: 1 } },
      });
    } finally {
      pending.output.resolve(success);
    }
    expect((await pending.response).status).toBe(409);
    expect(await prisma.aiMessage.count()).toBe(0);
  });

  it('releases the lease and sanitizes a failure while reading context after provider', async () => {
    readCurrent
      .mockImplementationOnce(async () => context)
      .mockRejectedValueOnce(new Error('private adapter diagnostics'));
    const id = randomUUID();
    const response = await send(manager, id).expect(500);
    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      details: {},
    });
    expect(JSON.stringify(response.body)).not.toContain(
      'private adapter diagnostics',
    );
    expect(await prisma.aiThread.count()).toBe(0);
    expect(await prisma.aiMessage.count()).toBe(0);
    await send(manager, id).expect(200);
  });

  it('rejects a replacement snapshot even if the task version and evidence are unchanged', async () => {
    const pending = startTurn();
    await pending.entered;
    context = {
      ...defaultContext,
      snapshotId: randomUUID(),
    };
    pending.output.resolve(gateway);
    const response = await pending.response;
    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({
      code: 'AI_CONTEXT_CHANGED',
      details: {},
    });
    expect(await prisma.aiMessage.count()).toBe(0);
  });

  it('holds the Task and ACL rows through the post-provider decision and commit', async () => {
    const recheck = deferred<void>();
    const continueRecheck = deferred<void>();
    readCurrent
      .mockImplementationOnce(async () => context)
      .mockImplementationOnce(async () => {
        recheck.resolve(undefined);
        await continueRecheck.promise;
        return context;
      });
    const response = send().then((result) => result);
    await recheck.promise;
    const writer = new Client({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    try {
      await writer.connect();
      await expect(
        writer.query('SELECT id FROM tasks WHERE id = $1 FOR UPDATE NOWAIT', [
          taskId,
        ]),
      ).rejects.toMatchObject({ code: '55P03' });
      await expect(
        writer.query(
          'SELECT id FROM workspace_memberships WHERE workspace_id = $1 AND user_id = $2 FOR UPDATE NOWAIT',
          [workspaceId, manager.id],
        ),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      continueRecheck.resolve(undefined);
      await writer.end();
    }
    expect((await response).status).toBe(200);
    expect(await prisma.aiMessage.count()).toBe(2);
  });

  it('rechecks Member assignment revocation separately from workspace membership', async () => {
    responsible.add(member.id);
    const pending = startTurn(randomUUID(), member);
    await pending.entered;
    responsible.delete(member.id);
    pending.output.resolve(timeout);
    const response = await pending.response;
    expect(response.status).toBe(403);
    expect(response.body.error.details).toEqual({});
    expect(await prisma.aiMessage.count()).toBe(0);
  });
});
