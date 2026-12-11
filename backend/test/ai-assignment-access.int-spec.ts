import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import type { Response } from 'supertest';
import type { App } from 'supertest/types.js';
import {
  AI_ASSIGNMENT_ACCESS,
  AI_CONTEXT,
  type AiContext,
  type AiContextPort,
} from '../src/ai/ai-context.port.js';
import {
  AI_PROVIDER,
  type ProviderResult,
  type RiskChatProvider,
} from '../src/ai/ai-provider.port.js';
import { GeminiRiskChatProvider } from '../src/ai/gemini-risk-chat-provider.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AssignmentService } from '../src/assignment/assignment.service.js';
import { validateEnv } from '../src/config/env.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RiskAiContext } from '../src/risk/risk-ai-context.js';
import { clearPublicTables, createIntegrationApp } from './int-test-helpers.js';
import {
  addToTeam,
  api,
  createTeam,
  createWorkspace,
  joinWorkspace,
  user,
  type TestUser,
} from './wp014b-helpers.js';

const context: AiContext = {
  snapshotId: randomUUID(),
  riskLevel: 'LOW',
  visibilityKey: 'task:metadata',
  evidence: [
    {
      id: 'snapshot-progress',
      provenance: 'SNAPSHOT_EVIDENCE',
      source: 'task',
      field: 'progress',
      value: 30,
      visibilityKey: 'task:progress',
    },
  ],
};

const success = {
  ok: true,
  content: 'Private provider answer',
  evidenceIds: ['snapshot-progress'],
  suggestions: [],
  provider: 'test-provider',
  model: 'test-model',
  latencyMs: 1,
} satisfies ProviderResult;

const quota = {
  ok: false,
  errorCode: 'AI_QUOTA_EXCEEDED',
  retryable: false,
} satisfies ProviderResult;

type AssignmentRef = { id: string; version: number };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function waitForBlockedQuery(
  observer: Client,
  blocker: number,
  clause: string,
) {
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    const result = await observer.query(
      'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)) AND query LIKE $2',
      [blocker, `%${clause}%`],
    );
    if (result.rowCount === 1) return;
  }
  throw new Error(`No query reached the expected lock wait: ${clause}`);
}

describe('WP-040A · real Assignment Access in PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let manager: TestUser;
  let member: TestUser;
  let backup: TestUser;
  let workspaceId: string;
  let teamId: string;
  let taskId: string;
  const generate = vi.fn<RiskChatProvider['generate']>();
  const readCurrent = vi.fn<AiContextPort['readCurrent']>();

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_CONTEXT)
      .useValue({
        readCurrent,
        readVisibleKeys: async (_tx, _scope, keys) =>
          keys.filter(
            (key) =>
              key === context.visibilityKey ||
              context.evidence.some((fact) => fact.visibilityKey === key),
          ),
      } satisfies AiContextPort)
      .overrideProvider(AI_PROVIDER)
      .useValue({ generate } satisfies RiskChatProvider)
      .compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApp(app, validateEnv(process.env));
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await clearPublicTables(prisma);
    readCurrent.mockReset().mockResolvedValue(context);
    generate.mockReset().mockResolvedValue(success);
    manager = await user(app, 'acl-manager@example.com', 'Manager');
    member = await user(app, 'acl-member@example.com', 'Member');
    backup = await user(app, 'acl-backup@example.com', 'Backup');
    workspaceId = await createWorkspace(app, manager);
    teamId = await createTeam(app, manager, workspaceId, 'AI Team');
    await addToTeam(app, manager, teamId, manager);
    for (const caller of [member, backup]) {
      await joinWorkspace(app, manager, caller, workspaceId);
      await addToTeam(app, manager, teamId, caller);
    }
    const task = await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title: 'Assignment and AI access',
        accountableUserId: manager.id,
        priority: 'LOW',
        deadlineAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        deadlineType: 'FLEXIBLE',
        requiredPeople: 2,
        assignmentMode: 'DIRECT',
      })
      .expect(201);
    taskId = task.body.id as string;
  });

  afterAll(async () => {
    await app?.close();
  });

  const path = () => `/tasks/${taskId}/ai-thread`;

  function send(caller: TestUser, content = 'Private question') {
    return api(app, caller)
      .post(`${path()}/messages`)
      .send({ content, clientMessageId: randomUUID() });
  }

  async function assign(...callers: TestUser[]): Promise<AssignmentRef[]> {
    const task = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    const result = await api(app, manager)
      .post(`/tasks/${taskId}/direct-assignments`)
      .send({
        userIds: callers.map(({ id }) => id),
        expectedVersion: task.version,
      })
      .expect(201);
    const assignments = result.body as (AssignmentRef & { userId: string })[];
    return callers.map(({ id }) => {
      const row = assignments.find(({ userId }) => userId === id);
      if (!row)
        throw new Error('Direct Assignment returned no row for the caller');
      return row;
    });
  }

  async function respond(
    caller: TestUser,
    assignment: AssignmentRef,
    response: 'ACCEPTED' | 'DECLINED' = 'ACCEPTED',
  ): Promise<AssignmentRef> {
    const result = await api(app, caller)
      .post(`/assignments/${assignment.id}/respond`)
      .send({ response, expectedVersion: assignment.version })
      .expect(200);
    return result.body as AssignmentRef;
  }

  async function acceptTwo() {
    const [forMember, forBackup] = await assign(member, backup);
    await respond(backup, forBackup);
    return respond(member, forMember);
  }

  function managerEnd(assignment: AssignmentRef) {
    return api(app, manager)
      .post(`/assignments/${assignment.id}/manager-end`)
      .send({
        reason: 'Change of responsibility',
        expectedVersion: assignment.version,
      });
  }

  it('grants Manager and active R access to their own threads only', async () => {
    const [pending] = await assign(member);
    await respond(member, pending);
    const own = await send(member, 'Member private question').expect(200);
    expect(own.body.assistantMessage.content).toBe(success.content);
    const empty = await api(app, manager).get(path()).expect(200);
    expect(empty.body.messages).toEqual([]);
    const other = await send(manager, 'Manager private question').expect(200);
    expect(other.body.thread.id).not.toBe(own.body.thread.id);
    expect(
      (await api(app, member).get(path()).expect(200)).body.messages,
    ).toEqual([
      expect.objectContaining({
        role: 'USER',
        content: 'Member private question',
      }),
      expect.objectContaining({ role: 'ASSISTANT', content: success.content }),
    ]);
    await api(app, manager).delete(path()).expect(204);
    expect(await prisma.aiThread.count({ where: { userId: member.id } })).toBe(
      1,
    );
    expect(await prisma.aiThread.count({ where: { userId: manager.id } })).toBe(
      0,
    );
  });

  it.each(['unassigned', 'pending', 'declined'] as const)(
    'denies a visible task to a Member with %s assignment access',
    async (state) => {
      if (state !== 'unassigned') {
        const [pending] = await assign(member);
        if (state === 'declined') await respond(member, pending, 'DECLINED');
      }
      await api(app, member).get(path()).expect(403);
      await api(app, member).delete(path()).expect(403);
      const result = await send(member).expect(403);
      expect(result.body.error.code).toBe('FORBIDDEN');
      expect(readCurrent).not.toHaveBeenCalled();
      expect(generate).not.toHaveBeenCalled();
      expect(await prisma.aiThread.count()).toBe(0);
    },
  );

  it('denies cross-workspace access and rejects a mismatched workspace in the adapter', async () => {
    const [pending] = await assign(member);
    await respond(member, pending);
    const outsider = await user(
      app,
      'acl-outsider@example.com',
      'Other manager',
    );
    const otherWorkspace = await createWorkspace(app, outsider);
    await send(outsider).expect(404);
    const access = app.get(AssignmentService);
    await expect(
      prisma.$transaction((tx) =>
        access.isActiveResponsible(tx, {
          workspaceId: otherWorkspace,
          taskId,
          userId: member.id,
        }),
      ),
    ).resolves.toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });

  it.each(['inactive workspace membership', 'no team membership'] as const)(
    'hides the task with %s even when the assignment is accepted',
    async (membership) => {
      const [pending] = await assign(member);
      await respond(member, pending);
      if (membership === 'inactive workspace membership') {
        await prisma.workspaceMembership.update({
          where: { workspaceId_userId: { workspaceId, userId: member.id } },
          data: { status: 'INACTIVE' },
        });
      } else {
        await prisma.teamMembership.delete({
          where: { teamId_userId: { teamId, userId: member.id } },
        });
      }
      await send(member).expect(404);
      expect(generate).not.toHaveBeenCalled();
    },
  );

  it('persists the approved provider error and fallback while R remains active', async () => {
    const [pending] = await assign(member);
    await respond(member, pending);
    generate.mockResolvedValueOnce(quota);
    const result = await send(member).expect(503);
    expect(result.body.error).toMatchObject({
      code: quota.errorCode,
      details: {
        retryable: false,
        messageId: expect.any(String),
        fallbackExplanation: expect.stringContaining('progress = 30'),
      },
    });
    expect(
      await prisma.aiMessage.findMany({ orderBy: { role: 'asc' } }),
    ).toMatchObject([
      { role: 'USER', status: null },
      {
        role: 'ASSISTANT',
        status: 'FAILED',
        errorCode: quota.errorCode,
        content: '',
      },
    ]);
  });

  it('revokes GET, POST and DELETE after Manager ends an accepted assignment', async () => {
    const active = await acceptTwo();
    await send(member).expect(200);
    const ended = await managerEnd(active).expect(200);
    expect(ended.body).toMatchObject({
      status: 'ACCEPTED',
      endedAt: expect.any(String),
      endedReason: 'ENDED_BY_MANAGER',
    });
    await api(app, member).get(path()).expect(403);
    await api(app, member).delete(path()).expect(403);
    await send(member).expect(403);
    expect(generate).toHaveBeenCalledOnce();
    expect(await prisma.aiMessage.count()).toBe(2);
  });

  it.each([
    { outcome: 'success', providerResult: success },
    { outcome: 'quota error', providerResult: quota },
  ])(
    'rejects provider $outcome when Manager commits revocation in flight',
    async ({ providerResult }) => {
      const active = await acceptTwo();
      const providerEntered = deferred<void>();
      const providerOutput = deferred<ProviderResult>();
      generate.mockImplementationOnce(() => {
        providerEntered.resolve();
        return providerOutput.promise;
      });
      const response = send(member).then((result) => result);
      await Promise.race([
        providerEntered.promise,
        response.then(() => {
          throw new Error('AI request completed before provider entry');
        }),
      ]);
      try {
        // The writer must commit while the provider is still waiting.
        await managerEnd(active).expect(200);
      } finally {
        providerOutput.resolve(providerResult);
      }
      const denied = await response;
      expect(denied.status).toBe(403);
      expect(denied.body).toEqual({
        error: {
          code: 'FORBIDDEN',
          message: 'Bạn không có quyền sử dụng AI Chat cho task này.',
          details: {},
        },
      });
      expect(await prisma.aiMessage.count()).toBe(0);
      expect(
        await prisma.aiThread.count({
          where: { processingStartedAt: { not: null } },
        }),
      ).toBe(0);
    },
  );

  it('takes the Task lock before waiting for the accepted Assignment row', async () => {
    const [pending] = await assign(member);
    const active = await respond(member, pending);
    const connectionString = process.env.TEST_DATABASE_URL;
    const blocker = new Client({ connectionString });
    const observer = new Client({ connectionString });
    let response: Promise<Response>;
    try {
      await blocker.connect();
      await observer.connect();
      await blocker.query('BEGIN');
      const {
        rows: [{ pid }],
      } = await blocker.query<{ pid: number }>(
        'SELECT pg_backend_pid() AS pid',
      );
      await blocker.query(
        'SELECT id FROM assignments WHERE id = $1 FOR UPDATE',
        [active.id],
      );
      response = send(member).then((result) => result);
      await waitForBlockedQuery(observer, pid, 'FOR SHARE OF a');
      await expect(
        observer.query('SELECT id FROM tasks WHERE id = $1 FOR UPDATE NOWAIT', [
          taskId,
        ]),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      await blocker.end();
      await observer.end();
    }
    expect((await response).status).toBe(200);
  });

  it('holds the Assignment lock through finalization while Manager-end waits on Task', async () => {
    const active = await acceptTwo();
    const finalizing = deferred<number>();
    const continueFinalization = deferred<void>();
    readCurrent
      .mockResolvedValueOnce(context)
      .mockImplementationOnce(async (tx) => {
        const [connection] = await tx.$queryRaw<
          Array<{ pid: number }>
        >`SELECT pg_backend_pid() AS pid`;
        finalizing.resolve(connection.pid);
        await continueFinalization.promise;
        return context;
      });
    const observer = new Client({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    await observer.connect();
    const response = send(member).then((result) => result);
    let writer: Promise<Response>;
    try {
      const pid = await Promise.race([
        finalizing.promise,
        response.then(() => {
          throw new Error('AI request completed before finalization');
        }),
      ]);
      await expect(
        observer.query(
          'SELECT id FROM assignments WHERE id = $1 FOR UPDATE NOWAIT',
          [active.id],
        ),
      ).rejects.toMatchObject({ code: '55P03' });
      writer = managerEnd(active).then((result) => result);
      await waitForBlockedQuery(observer, pid, 'FOR UPDATE OF t');
    } finally {
      continueFinalization.resolve();
      await observer.end();
    }
    expect((await response).status).toBe(200);
    expect((await writer).status).toBe(200);
    await api(app, member).get(path()).expect(403);
    expect(await prisma.aiMessage.count()).toBe(2);
  });

  it('uses AssignmentService and returns visible task evidence from Risk Context', async () => {
    const [pending] = await assign(member);
    await respond(member, pending);
    const productionApp = await createIntegrationApp();
    try {
      expect(productionApp.get(AI_ASSIGNMENT_ACCESS)).toBe(
        productionApp.get(AssignmentService),
      );
      const productionContext: AiContextPort = productionApp.get(RiskAiContext);
      expect(productionApp.get(AI_CONTEXT)).toBe(productionContext);
      const task = await prisma.task.findUniqueOrThrow({
        where: { id: taskId },
      });
      const scope = {
        workspaceId,
        teamId,
        taskId,
        userId: member.id,
        role: 'MEMBER',
        taskVersion: task.version,
      } as const;
      await prisma.$transaction(async (tx) => {
        const taskKey = `v1:task:${taskId}`;
        const current = await productionContext.readCurrent(tx, scope);
        expect(current?.visibilityKey).toBe(taskKey);
        expect(current?.evidence).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: 'task-progress',
              field: 'progress',
              provenance: 'TASK_FACT',
            }),
          ]),
        );
        expect(
          await productionContext.readVisibleKeys(tx, scope, [
            taskKey,
            'task:metadata',
          ]),
        ).toEqual([taskKey]);
      });
      await api(productionApp, member).get(path()).expect(200);
      await api(productionApp, backup).get(path()).expect(403);
      await api(productionApp, backup)
        .post(`${path()}/messages`)
        .send({ content: 'Question', clientMessageId: randomUUID() })
        .expect(403);
      expect(await prisma.aiThread.count()).toBe(0);
    } finally {
      await productionApp.close();
    }
  });

  it('wires the real Risk Context to Gemini and maps an isolated provider failure to 502', async () => {
    const [pending] = await assign(member);
    await respond(member, pending);
    const productionApp = await createIntegrationApp();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('QA provider fixture unavailable'));
    try {
      const provider = productionApp.get<RiskChatProvider>(AI_PROVIDER);
      expect(provider).toBeInstanceOf(GeminiRiskChatProvider);
      expect(productionApp.get(AI_ASSIGNMENT_ACCESS)).toBe(
        productionApp.get(AssignmentService),
      );
      const generateSpy = vi.spyOn(provider, 'generate');
      for (const caller of [manager, member]) {
        const denied = await api(productionApp, caller)
          .post(`${path()}/messages`)
          .send({
            content: 'Is Risk Context available?',
            clientMessageId: randomUUID(),
          })
          .expect(502);
        expect(denied.body.error.code).toBe('AI_PROVIDER_ERROR');
      }
      await api(productionApp, backup)
        .post(`${path()}/messages`)
        .send({
          content: 'Is Risk Context available?',
          clientMessageId: randomUUID(),
        })
        .expect(403);
      expect(generateSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const stored = await prisma.aiMessage.findMany({
        where: { role: 'ASSISTANT' },
        select: { status: true, errorCode: true, content: true },
      });
      expect(stored).toEqual(
        Array.from({ length: 2 }, () => ({
          status: 'FAILED',
          errorCode: 'AI_PROVIDER_ERROR',
          content: '',
        })),
      );
    } finally {
      fetchSpy.mockRestore();
      await productionApp.close();
    }
  });

  it('keeps access while a Withdrawal is PENDING and revokes it once the Manager approves', async () => {
    const forMember = await acceptTwo();
    const requested = await api(app, member)
      .post(`/assignments/${forMember.id}/withdrawal-requests`)
      .send({ reason: 'Overloaded', expectedVersion: forMember.version })
      .expect(201);

    await send(member, 'Still mine while pending').expect(200);

    await api(app, manager)
      .post(`/withdrawal-requests/${requested.body.id}/approve`)
      .send({ expectedVersion: requested.body.version })
      .expect(200);

    generate.mockClear();

    await api(app, member).get(path()).expect(403);
    const denied = await send(member, 'After approval').expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    expect(generate).not.toHaveBeenCalled();

    expect(
      await prisma.aiMessage.count({
        where: { content: 'After approval' },
      }),
    ).toBe(0);

    await send(backup, 'Remaining R still allowed').expect(200);
  });

  it('grants a Replacement access only after Accept and revokes the replaced R atomically', async () => {
    const [pending] = await assign(member);
    const forMember = await respond(member, pending);

    const offer = await api(app, manager)
      .post(`/assignments/${forMember.id}/replacements`)
      .send({
        replacementUserId: backup.id,
        reason: 'Handover',
        expectedVersion: forMember.version,
      })
      .expect(201);

    await send(backup, 'Before accept').expect(403);
    await send(member, 'Old R before accept').expect(200);

    await respond(backup, offer.body as AssignmentRef);

    await send(backup, 'After accept').expect(200);
    await api(app, member).get(path()).expect(403);
    await send(member, 'Old R after accept').expect(403);
  });
});
