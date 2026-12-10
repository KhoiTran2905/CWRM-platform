import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import {
  lockLeavingTasks,
  releaseLeavingAssignments,
  withLeaveRetry,
} from '../src/assignment/assignment.service.js';
import { AuditService } from '../src/audit/audit.service.js';
import { ApiException } from '../src/common/errors/api.exception.js';
import { isTransactionConflict } from '../src/common/errors/prisma-errors.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { clearPublicTables, createIntegrationApp } from './int-test-helpers.js';
import {
  addToTeam,
  api,
  auditActions,
  createTeam,
  createWorkspace,
  joinWorkspace,
  user,
  type TestUser,
} from './wp014b-helpers.js';

interface Ref {
  id: string;
  version: number;
}

describe('WP-024B · Withdrawal và replacement với PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createIntegrationApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await clearPublicTables(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Team Content gồm manager, alice, bob, dave; task có R Accepted là những người trong `responsible`. */
  async function setup(requiredPeople: number, responsible: string[]) {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const dave = await user(app, 'dave@example.com', 'Dave');
    const people: Record<string, TestUser> = { alice, bob, dave };
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [alice, bob, dave]) {
      await joinWorkspace(app, manager, member, workspaceId);
    }
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, alice, bob, dave]) {
      await addToTeam(app, manager, teamId, member);
    }
    const task = await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title: 'Viết bài',
        accountableUserId: manager.id,
        priority: 'MEDIUM',
        deadlineAt: '2026-12-15T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople,
        assignmentMode: 'DIRECT',
      })
      .expect(201);
    const taskId = task.body.id as string;
    const offers = (
      await api(app, manager)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({
          userIds: responsible.map((name) => people[name].id),
          expectedVersion: 1,
        })
        .expect(201)
    ).body as Ref[];
    const r: Record<string, Ref> = {};
    for (const [i, name] of responsible.entries()) {
      r[name] = (
        await api(app, people[name])
          .post(`/assignments/${offers[i].id}/respond`)
          .send({ response: 'ACCEPTED', expectedVersion: 1 })
          .expect(200)
      ).body;
    }
    return { manager, alice, bob, dave, workspaceId, taskId, r };
  }

  function withdraw(member: TestUser, assignment: Ref, status = 201) {
    return api(app, member)
      .post(`/assignments/${assignment.id}/withdrawal-requests`)
      .send({ reason: 'Bận việc khác', expectedVersion: assignment.version })
      .expect(status);
  }

  function replace(
    manager: TestUser,
    assignment: Ref,
    replacementUserId: string,
    status = 201,
  ) {
    return api(app, manager)
      .post(`/assignments/${assignment.id}/replacements`)
      .send({
        replacementUserId,
        reason: 'Alice xin rút',
        expectedVersion: assignment.version,
      })
      .expect(status);
  }

  async function task(caller: TestUser, taskId: string) {
    return (await api(app, caller).get(`/tasks/${taskId}`).expect(200)).body;
  }

  it('xin rút: chỉ chủ R Accepted, lý do bắt buộc, PENDING không kết thúc R, trùng trả 409', async () => {
    const { manager, alice, bob, taskId, r } = await setup(1, ['alice']);
    await api(app, alice)
      .post(`/assignments/${r.alice.id}/withdrawal-requests`)
      .send({ reason: '  ', expectedVersion: r.alice.version })
      .expect(400);
    await withdraw(bob, r.alice, 403);
    await api(app, alice)
      .post(`/assignments/${r.alice.id}/withdrawal-requests`)
      .send({ reason: 'x', expectedVersion: 99 })
      .expect(409);

    const created = await withdraw(alice, r.alice);
    expect(created.body).toMatchObject({
      assignmentId: r.alice.id,
      taskId,
      taskTitle: 'Viết bài',
      requesterUserId: alice.id,
      requesterDisplayName: 'Alice',
      reason: 'Bận việc khác',
      status: 'PENDING',
      decidedByUserId: null,
      decidedAt: null,
      decisionReason: null,
      version: 1,
    });
    const duplicate = await withdraw(alice, r.alice, 409);
    expect(duplicate.body.error.code).toBe('UNIQUE_CONFLICT');

    const memberView = await task(alice, taskId);
    expect(memberView.responsibleUserIds).toEqual([alice.id]);
    expect(memberView.availableActions).toContain('CANCEL_WITHDRAWAL');
    expect(memberView.availableActions).not.toContain('REQUEST_WITHDRAWAL');
    const managerView = await task(manager, taskId);
    expect(managerView.availableActions).toEqual(
      expect.arrayContaining(['REJECT_WITHDRAWAL', 'CREATE_REPLACEMENT']),
    );
    // R cuối: không có APPROVE_WITHDRAWAL, duyệt trả 422.
    expect(managerView.availableActions).not.toContain('APPROVE_WITHDRAWAL');
    const last = await api(app, manager)
      .post(`/withdrawal-requests/${created.body.id}/approve`)
      .send({ expectedVersion: 1 })
      .expect(422);
    expect(last.body.error.code).toBe('RESPONSIBILITY_REQUIRED');
  });

  it('duyệt khi còn R khác: kết thúc WITHDRAWN, tăng version task, ghi audit; từ chối cần lý do và giữ R', async () => {
    const { manager, alice, bob, workspaceId, taskId, r } = await setup(2, [
      'alice',
      'bob',
    ]);
    const forAlice = (await withdraw(alice, r.alice)).body;
    const forBob = (await withdraw(bob, r.bob)).body;
    await api(app, alice)
      .post(`/withdrawal-requests/${forAlice.id}/approve`)
      .send({ expectedVersion: 1 })
      .expect(403);
    const before = (await task(manager, taskId)).version;

    const approved = await api(app, manager)
      .post(`/withdrawal-requests/${forAlice.id}/approve`)
      .send({ decisionReason: 'Đồng ý', expectedVersion: 1 })
      .expect(200);
    expect(approved.body).toMatchObject({
      status: 'APPROVED',
      decidedByUserId: manager.id,
      decidedAt: expect.any(String),
      decisionReason: 'Đồng ý',
      version: 2,
    });
    const after = await task(manager, taskId);
    expect(after.responsibleUserIds).toEqual([bob.id]);
    expect(after.version).toBe(before + 1);
    expect(
      await prisma.assignment.findUniqueOrThrow({ where: { id: r.alice.id } }),
    ).toMatchObject({
      status: 'ACCEPTED',
      endedReason: 'WITHDRAWN',
      endedByUserId: manager.id,
    });
    expect(await auditActions(prisma, forAlice.id)).toEqual([
      'WITHDRAWAL_REQUESTED',
      'WITHDRAWAL_APPROVED',
    ]);
    expect(await auditActions(prisma, r.alice.id)).toContain(
      'ASSIGNMENT_WITHDRAWN',
    );

    await api(app, manager)
      .post(`/withdrawal-requests/${forBob.id}/reject`)
      .send({ expectedVersion: 1 })
      .expect(400);
    const rejected = await api(app, manager)
      .post(`/withdrawal-requests/${forBob.id}/reject`)
      .send({ decisionReason: 'Cần Bob hoàn thành', expectedVersion: 1 })
      .expect(200);
    expect(rejected.body).toMatchObject({
      status: 'REJECTED',
      decisionReason: 'Cần Bob hoàn thành',
    });
    expect((await task(manager, taskId)).responsibleUserIds).toEqual([bob.id]);

    const list = await api(app, manager)
      .get(
        `/workspaces/${workspaceId}/withdrawal-requests?status=REJECTED&taskId=${taskId}`,
      )
      .expect(200);
    expect(list.body).toMatchObject({ total: 1, items: [{ id: forBob.id }] });
    await api(app, bob)
      .get(`/workspaces/${workspaceId}/withdrawal-requests`)
      .expect(403);
  });

  it('hủy: chỉ chủ request, chỉ khi PENDING', async () => {
    const { manager, alice, r } = await setup(1, ['alice']);
    const request = (await withdraw(alice, r.alice)).body;
    await api(app, manager)
      .post(`/withdrawal-requests/${request.id}/cancel`)
      .send({ expectedVersion: 1 })
      .expect(403);
    const cancelled = await api(app, alice)
      .post(`/withdrawal-requests/${request.id}/cancel`)
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(cancelled.body).toMatchObject({
      status: 'CANCELLED',
      decidedByUserId: alice.id,
    });
    const again = await api(app, alice)
      .post(`/withdrawal-requests/${request.id}/cancel`)
      .send({ expectedVersion: 2 })
      .expect(422);
    expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    // Hủy xong thì xin rút lại được.
    await withdraw(alice, r.alice);
  });

  it('replacement R cuối: R cũ giữ tới khi Accept; Accept thay nguyên tử, đóng withdrawal; tối đa một replacement chờ', async () => {
    const { manager, alice, bob, dave, taskId, r } = await setup(1, ['alice']);
    const request = (await withdraw(alice, r.alice)).body;
    const forBob = (await replace(manager, r.alice, bob.id)).body;
    expect(forBob).toMatchObject({
      userId: bob.id,
      status: 'PENDING_ACCEPTANCE',
      source: 'REPLACEMENT',
      replacesAssignmentId: r.alice.id,
    });
    const second = await replace(manager, r.alice, dave.id, 409);
    expect(second.body.error.code).toBe('UNIQUE_CONFLICT');
    await replace(manager, r.alice, alice.id, 409);

    const pending = await task(manager, taskId);
    expect(pending.responsibleUserIds).toEqual([alice.id]);
    expect(pending.occupiedSlots).toBe(1);
    expect(pending.availableActions).not.toContain('CREATE_REPLACEMENT');

    const accepted = await api(app, bob)
      .post(`/assignments/${forBob.id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(200);
    expect(accepted.body.status).toBe('ACCEPTED');
    expect((await task(manager, taskId)).responsibleUserIds).toEqual([bob.id]);
    expect(
      await prisma.assignment.findUniqueOrThrow({ where: { id: r.alice.id } }),
    ).toMatchObject({ endedReason: 'REPLACED', endedByUserId: bob.id });
    expect(
      await prisma.withdrawalRequest.findUniqueOrThrow({
        where: { id: request.id },
      }),
    ).toMatchObject({ status: 'APPROVED', decidedByUserId: bob.id });
    expect(await auditActions(prisma, r.alice.id)).toContain(
      'ASSIGNMENT_REPLACED',
    );
  });

  it('decline hoặc Manager hủy replacement giữ R cũ', async () => {
    const { manager, alice, bob, dave, taskId, r } = await setup(1, ['alice']);
    const forBob = (await replace(manager, r.alice, bob.id)).body;
    await api(app, bob)
      .post(`/assignments/${forBob.id}/respond`)
      .send({ response: 'DECLINED', expectedVersion: 1 })
      .expect(200);
    const forDave = (await replace(manager, r.alice, dave.id)).body;
    await api(app, manager)
      .post(`/assignments/${forDave.id}/manager-end`)
      .send({ reason: 'Đổi ý', expectedVersion: 1 })
      .expect(200);
    expect((await task(manager, taskId)).responsibleUserIds).toEqual([
      alice.id,
    ]);
  });

  it('R cũ đã kết thúc và task đủ người thì Accept replacement trả 409 CAPACITY_EXCEEDED', async () => {
    const { manager, alice, bob, dave, taskId, r } = await setup(2, [
      'alice',
      'bob',
    ]);
    const forDave = (await replace(manager, r.alice, dave.id)).body;
    await api(app, manager)
      .post(`/assignments/${r.alice.id}/manager-end`)
      .send({ reason: 'Chuyển việc', expectedVersion: r.alice.version })
      .expect(200);
    const offers = await api(app, manager)
      .post(`/tasks/${taskId}/direct-assignments`)
      .send({
        userIds: [alice.id],
        expectedVersion: (await task(manager, taskId)).version,
      })
      .expect(201);
    await api(app, alice)
      .post(`/assignments/${offers.body[0].id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(200);
    const full = await api(app, dave)
      .post(`/assignments/${forDave.id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(409);
    expect(full.body.error.code).toBe('CAPACITY_EXCEEDED');
    expect((await task(manager, taskId)).responsibleUserIds).toEqual([
      bob.id,
      alice.id,
    ]);
  });

  it('task REVIEW: không xin rút, không duyệt, không gửi replacement (422)', async () => {
    const { manager, alice, bob, taskId, r } = await setup(2, ['alice', 'bob']);
    const request = (await withdraw(alice, r.alice)).body;
    await prisma.task.update({
      where: { id: taskId },
      data: { status: 'REVIEW', currentReviewSince: new Date() },
    });
    const codes = [
      (await withdraw(bob, r.bob, 422)).body.error.code,
      (
        await api(app, manager)
          .post(`/withdrawal-requests/${request.id}/approve`)
          .send({ expectedVersion: 1 })
          .expect(422)
      ).body.error.code,
      (await replace(manager, r.alice, bob.id, 422)).body.error.code,
    ];
    expect(codes).toEqual(
      Array(3).fill('ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW'),
    );
  });

  it('hai lượt duyệt rút đồng thời trên 2 R: đúng một lượt thành công, task luôn còn R', async () => {
    const { manager, alice, bob, taskId, r } = await setup(2, ['alice', 'bob']);
    const requests = [
      (await withdraw(alice, r.alice)).body,
      (await withdraw(bob, r.bob)).body,
    ];
    const results = await Promise.all(
      requests.map((request: Ref) =>
        api(app, manager)
          .post(`/withdrawal-requests/${request.id}/approve`)
          .send({ expectedVersion: 1 }),
      ),
    );
    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([
      200, 422,
    ]);
    expect((await task(manager, taskId)).responsibleUserIds).toHaveLength(1);
  });

  it('hai replacement đồng thời cho cùng assignment: đúng một replacement được tạo', async () => {
    const { manager, bob, dave, r } = await setup(1, ['alice']);
    const results = await Promise.all(
      [bob.id, dave.id].map((id) =>
        api(app, manager)
          .post(`/assignments/${r.alice.id}/replacements`)
          .send({ replacementUserId: id, reason: 'Thay', expectedVersion: 2 }),
      ),
    );
    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
  });

  it('vừa có replacement chờ vừa được Direct: Accept cái thứ hai trả 409 UNIQUE_CONFLICT, không lỗi 500', async () => {
    const { manager, bob, taskId, r } = await setup(2, ['alice']);
    const forBob = (await replace(manager, r.alice, bob.id)).body;
    const direct = await api(app, manager)
      .post(`/tasks/${taskId}/direct-assignments`)
      .send({
        userIds: [bob.id],
        expectedVersion: (await task(manager, taskId)).version,
      })
      .expect(201);
    await api(app, bob)
      .post(`/assignments/${forBob.id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(200);
    const second = await api(app, bob)
      .post(`/assignments/${direct.body[0].id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(409);
    expect(second.body.error.code).toBe('UNIQUE_CONFLICT');
  });

  describe('Guard R khi rời team/workspace (C49-RV01)', () => {
    const responsible = async (taskId: string) =>
      (
        await prisma.assignment.findMany({
          where: { taskId, status: 'ACCEPTED', endedAt: null },
          select: { userId: true },
        })
      ).map((row) => row.userId);

    it('R cuối: gỡ khỏi team, gỡ khỏi workspace và chuyển INACTIVE đều trả 422, không đổi gì', async () => {
      const { manager, alice, workspaceId, taskId } = await setup(1, ['alice']);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const attempts = [
        api(app, manager).delete(`/teams/${teamId}/members/${alice.id}`),
        api(app, manager).delete(
          `/workspaces/${workspaceId}/members/${alice.id}`,
        ),
        api(app, manager)
          .patch(`/workspaces/${workspaceId}/members/${alice.id}`)
          .send({ status: 'INACTIVE', reason: 'Nghỉ' }),
      ];
      for (const attempt of attempts) {
        const res = await attempt.expect(422);
        expect(res.body.error).toMatchObject({
          code: 'RESPONSIBILITY_REQUIRED',
          details: { lastResponsibleTaskIds: [taskId] },
        });
      }
      expect(await responsible(taskId)).toEqual([alice.id]);
      const membership = await prisma.teamMembership.findFirstOrThrow({
        where: { teamId, userId: alice.id },
      });
      expect(membership.status).toBe('ACTIVE');
    });

    it('còn R khác: gỡ khỏi team kết thúc R và hủy đề nghị chờ của người đó, đóng withdrawal PENDING, ghi audit', async () => {
      const { manager, alice, bob, dave, taskId, r } = await setup(3, [
        'alice',
        'bob',
      ]);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const request = (await withdraw(alice, r.alice)).body;
      const [offer] = (
        await api(app, manager)
          .post(`/tasks/${taskId}/direct-assignments`)
          .send({
            userIds: [dave.id],
            expectedVersion: (await task(manager, taskId)).version,
          })
          .expect(201)
      ).body;
      await api(app, manager)
        .delete(`/teams/${teamId}/members/${alice.id}`)
        .expect(204);
      await api(app, manager)
        .delete(`/teams/${teamId}/members/${dave.id}`)
        .expect(204);
      expect(await responsible(taskId)).toEqual([bob.id]);
      expect(
        await prisma.assignment.findUniqueOrThrow({
          where: { id: r.alice.id },
        }),
      ).toMatchObject({
        endedReason: 'ENDED_BY_MANAGER',
        endedByUserId: manager.id,
      });
      expect(
        await prisma.assignment.findUniqueOrThrow({ where: { id: offer.id } }),
      ).toMatchObject({ endedReason: 'CANCELLED_BY_MANAGER' });
      expect(
        await prisma.withdrawalRequest.findUniqueOrThrow({
          where: { id: request.id },
        }),
      ).toMatchObject({ status: 'APPROVED', decidedByUserId: manager.id });
      const log = await prisma.auditLog.findFirstOrThrow({
        where: { objectId: r.alice.id, action: 'ASSIGNMENT_ENDED' },
      });
      expect(log.reason).toBe('Thành viên bị gỡ khỏi team.');
    });

    it('rời workspace khi còn R khác thì kết thúc R; task REVIEW trả 422 ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW', async () => {
      const { manager, alice, bob, workspaceId, taskId } = await setup(2, [
        'alice',
        'bob',
      ]);
      await prisma.task.update({
        where: { id: taskId },
        data: { status: 'REVIEW', currentReviewSince: new Date() },
      });
      const review = await api(app, manager)
        .delete(`/workspaces/${workspaceId}/members/${alice.id}`)
        .expect(422);
      expect(review.body.error).toMatchObject({
        code: 'ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW',
        details: { taskIds: [taskId] },
      });
      await prisma.task.update({
        where: { id: taskId },
        data: { status: 'TO_DO', currentReviewSince: null },
      });
      await api(app, manager)
        .delete(`/workspaces/${workspaceId}/members/${alice.id}`)
        .expect(204);
      expect(await responsible(taskId)).toEqual([bob.id]);
    });

    it('gỡ khỏi team đồng thời với duyệt rút của R còn lại: task luôn còn đúng một R', async () => {
      const { manager, alice, bob, taskId, r } = await setup(2, [
        'alice',
        'bob',
      ]);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const request = (await withdraw(bob, r.bob)).body;
      const results = await Promise.all([
        api(app, manager).delete(`/teams/${teamId}/members/${alice.id}`),
        api(app, manager)
          .post(`/withdrawal-requests/${request.id}/approve`)
          .send({ expectedVersion: 1 }),
      ]);
      expect(results.filter((res) => res.status < 300)).toHaveLength(1);
      expect(results.filter((res) => res.status === 422)).toHaveLength(1);
      expect(await responsible(taskId)).toHaveLength(1);
    });
  });

  describe('Thứ tự khóa khi rời team (C49-RV01.1)', () => {
    const responsible = async (taskId: string) =>
      (
        await prisma.assignment.findMany({
          where: { taskId, status: 'ACCEPTED', endedAt: null },
          select: { userId: true },
        })
      ).map((row) => row.userId);

    async function secondTask(manager: TestUser, teamId: string) {
      return (
        await api(app, manager)
          .post('/tasks')
          .send({
            teamId,
            title: 'Task thứ hai',
            accountableUserId: manager.id,
            priority: 'MEDIUM',
            deadlineAt: '2026-12-15T10:00:00Z',
            deadlineType: 'FLEXIBLE',
            requiredPeople: 2,
            assignmentMode: 'DIRECT',
          })
          .expect(201)
      ).body.id as string;
    }

    async function offerAndAccept(
      manager: TestUser,
      member: TestUser,
      taskId: string,
    ) {
      const { version } = await task(manager, taskId);
      const [offer] = (
        await api(app, manager)
          .post(`/tasks/${taskId}/direct-assignments`)
          .send({ userIds: [member.id], expectedVersion: version })
          .expect(201)
      ).body;
      return api(app, member)
        .post(`/assignments/${offer.id}/respond`)
        .send({ response: 'ACCEPTED', expectedVersion: 1 });
    }

    it('assignment mới commit trên task chưa khóa giữa hai bước: không khóa muộn, chạy lại từ bước 1', async () => {
      const { manager, alice, bob, workspaceId, taskId } = await setup(2, [
        'alice',
        'bob',
      ]);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const other = await secondTask(manager, teamId);
      expect((await offerAndAccept(manager, bob, other)).status).toBe(200);
      const scope = { workspaceId, teamId, userId: alice.id };
      const audit = app.get(AuditService);
      let attempts = 0;
      await withLeaveRetry(() =>
        prisma.$transaction(async (tx) => {
          attempts += 1;
          const locked = await lockLeavingTasks(tx, scope);
          if (attempts === 1) {
            // Commit ở connection khác trên task chưa bị khóa, trước khi bước 2 đọc lại.
            expect(locked).toEqual([taskId]);
            expect((await offerAndAccept(manager, alice, other)).status).toBe(
              200,
            );
          } else {
            expect(locked).toEqual([taskId, other].sort());
          }
          await releaseLeavingAssignments(
            tx,
            audit,
            scope,
            locked,
            manager.id,
            'Thành viên bị gỡ khỏi team.',
            new Date(),
          );
        }),
      );
      expect(attempts).toBe(2);
      for (const id of [taskId, other]) {
        expect(await responsible(id)).toEqual([bob.id]);
      }
    });

    it('C49-QA20: deadlock thật của PostgreSQL qua adapter-pg ($queryRaw ra P2010, kind TransactionWriteConflict), withLeaveRetry chạy lại và thành công', async () => {
      const { manager, workspaceId, taskId } = await setup(2, ['alice', 'bob']);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const other = await secondTask(manager, teamId);
      let release!: () => void;
      const bothLocked = new Promise<void>((resolve) => {
        let count = 0;
        release = () => {
          count += 1;
          if (count === 2) resolve();
        };
      });
      const lockTask = (
        tx: { $queryRaw: PrismaService['$queryRaw'] },
        id: string,
      ) => tx.$queryRaw`SELECT id FROM tasks WHERE id = ${id}::uuid FOR UPDATE`;
      // Hai transaction khóa hai task theo thứ tự ngược nhau: Postgres phát hiện deadlock và hủy một bên.
      const crossLock = (first: string, second: string) =>
        prisma.$transaction(async (tx) => {
          await lockTask(tx, first);
          release();
          await bothLocked;
          await lockTask(tx, second);
        });
      const settled = await Promise.allSettled([
        crossLock(taskId, other),
        crossLock(other, taskId),
      ]);
      const rejected = settled.filter((r) => r.status === 'rejected');
      expect(rejected).toHaveLength(1);
      const reason = (rejected[0] as PromiseRejectedResult).reason as {
        code?: string;
      };
      // $queryRaw ra P2010 kèm kind TransactionWriteConflict, không phải P2034 (C49-QA20).
      expect(reason.code).toBe('P2010');
      expect(isTransactionConflict(reason)).toBe(true);

      // Cùng lỗi đó trong withLeaveRetry: lượt 1 bị deadlock, lượt 2 chạy lại và commit.
      let attempts = 0;
      let unlock!: () => void;
      const held = new Promise<void>((resolve) => (unlock = resolve));
      let lockedOnce!: () => void;
      const blocker = prisma.$transaction(async (tx) => {
        await lockTask(tx, other);
        lockedOnce();
        await held;
        await lockTask(tx, taskId);
      });
      const blockerReady = new Promise<void>(
        (resolve) => (lockedOnce = resolve),
      );
      await blockerReady;
      const retried = withLeaveRetry(() =>
        prisma.$transaction(async (tx) => {
          attempts += 1;
          await lockTask(tx, taskId);
          if (attempts === 1) unlock();
          await lockTask(tx, other);
          return workspaceId;
        }),
      );
      const [blockerResult, retriedResult] = await Promise.allSettled([
        blocker,
        retried,
      ]);
      // Postgres chọn ngẫu nhiên bên bị hủy; nếu bên blocker bị hủy thì bên retry đi qua ngay ở lượt 1.
      if (blockerResult.status === 'rejected') {
        expect(isTransactionConflict(blockerResult.reason)).toBe(true);
        expect(attempts).toBe(1);
      } else {
        expect(attempts).toBe(2);
      }
      expect(retriedResult).toEqual({
        status: 'fulfilled',
        value: workspaceId,
      });
    });

    it('C49-QA21: hết 3 lượt trả 409 VERSION_CONFLICT, không kết thúc assignment nào và không ghi audit dở dang', async () => {
      const { manager, alice, bob, workspaceId, taskId } = await setup(2, [
        'alice',
        'bob',
      ]);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const scope = { workspaceId, teamId, userId: alice.id };
      const audit = app.get(AuditService);
      // Chuẩn bị 3 task, mỗi lượt có một assignment mới của alice commit giữa bước 1 và bước 2.
      const extra: string[] = [];
      for (let i = 0; i < 3; i++) {
        const id = await secondTask(manager, teamId);
        expect((await offerAndAccept(manager, bob, id)).status).toBe(200);
        extra.push(id);
      }
      const auditBefore = await prisma.auditLog.count();
      let attempts = 0;
      const failure = await withLeaveRetry(() =>
        prisma.$transaction(async (tx) => {
          const locked = await lockLeavingTasks(tx, scope);
          expect(
            (await offerAndAccept(manager, alice, extra[attempts])).status,
          ).toBe(200);
          attempts += 1;
          await releaseLeavingAssignments(
            tx,
            audit,
            scope,
            locked,
            manager.id,
            'Thành viên bị gỡ khỏi team.',
            new Date(),
          );
        }),
      ).catch((error: unknown) => error);
      expect(attempts).toBe(3);
      expect(failure).toBeInstanceOf(ApiException);
      expect((failure as ApiException).getStatus()).toBe(409);
      expect((failure as ApiException).code).toBe('VERSION_CONFLICT');
      expect((failure as ApiException).details).toEqual({});
      // Rollback toàn bộ: alice còn nguyên R ở task gốc và ở 3 task vừa Accept, không có assignment nào bị kết thúc.
      const ended = await prisma.assignment.count({
        where: { userId: alice.id, endedAt: { not: null } },
      });
      expect(ended).toBe(0);
      for (const id of [taskId, ...extra]) {
        expect(await responsible(id)).toContain(alice.id);
      }
      // Audit chỉ tăng do 3 lần giao/Accept ở connection khác (mỗi lần 2 dòng), không có dòng nào của lượt gỡ.
      const auditAfter = await prisma.auditLog.count();
      const leaveAudits = await prisma.auditLog.count({
        where: { reason: 'Thành viên bị gỡ khỏi team.' },
      });
      expect(leaveAudits).toBe(0);
      expect(auditAfter).toBeGreaterThan(auditBefore);
    });

    it('gỡ khỏi team đồng thời với Accept ở task khác: không lỗi 500, không còn assignment của người đã rời', async () => {
      const { manager, alice, bob, taskId } = await setup(2, ['alice', 'bob']);
      const teamId = (
        await prisma.task.findUniqueOrThrow({ where: { id: taskId } })
      ).teamId;
      const other = await secondTask(manager, teamId);
      expect((await offerAndAccept(manager, bob, other)).status).toBe(200);
      const { version } = await task(manager, other);
      const [offer] = (
        await api(app, manager)
          .post(`/tasks/${other}/direct-assignments`)
          .send({ userIds: [alice.id], expectedVersion: version })
          .expect(201)
      ).body;
      const results = await Promise.all([
        api(app, manager).delete(`/teams/${teamId}/members/${alice.id}`),
        api(app, alice)
          .post(`/assignments/${offer.id}/respond`)
          .send({ response: 'ACCEPTED', expectedVersion: 1 }),
      ]);
      expect(results.every((res) => res.status < 500)).toBe(true);
      expect(results[0].status).toBe(204);
      const active = await prisma.assignment.count({
        where: { userId: alice.id, endedAt: null, task: { teamId } },
      });
      expect(active).toBe(0);
      for (const id of [taskId, other]) {
        expect(await responsible(id)).toEqual([bob.id]);
      }
    });
  });

  describe('Accept replacement cạnh tranh', () => {
    it('Accept replacement đồng thời với duyệt rút R cuối: không mất R, không vượt requiredPeople', async () => {
      const { manager, alice, bob, taskId, r } = await setup(1, ['alice']);
      const request = (await withdraw(alice, r.alice)).body;
      const forBob = (await replace(manager, r.alice, bob.id)).body;
      await Promise.all([
        api(app, bob)
          .post(`/assignments/${forBob.id}/respond`)
          .send({ response: 'ACCEPTED', expectedVersion: 1 }),
        api(app, manager)
          .post(`/withdrawal-requests/${request.id}/approve`)
          .send({ expectedVersion: 1 }),
      ]);
      const rs = await prisma.assignment.findMany({
        where: { taskId, status: 'ACCEPTED', endedAt: null },
      });
      expect(rs.map((a) => a.userId)).toEqual([bob.id]);
    });

    it('Accept replacement đồng thời với Manager kết thúc R cũ: số R không vượt requiredPeople', async () => {
      const { manager, dave, taskId, r } = await setup(2, ['alice', 'bob']);
      const forDave = (await replace(manager, r.alice, dave.id)).body;
      await Promise.all([
        api(app, dave)
          .post(`/assignments/${forDave.id}/respond`)
          .send({ response: 'ACCEPTED', expectedVersion: 1 }),
        api(app, manager)
          .post(`/assignments/${r.alice.id}/manager-end`)
          .send({ reason: 'Chuyển việc', expectedVersion: r.alice.version }),
      ]);
      const count = await prisma.assignment.count({
        where: { taskId, status: 'ACCEPTED', endedAt: null },
      });
      expect(count).toBe(2);
    });
  });

  it('myPendingWithdrawal chỉ trả cho chính người xin rút (C49-RV02)', async () => {
    const { manager, alice, bob, workspaceId, taskId, r } = await setup(2, [
      'alice',
      'bob',
    ]);
    expect((await task(alice, taskId)).myPendingWithdrawal).toBeNull();
    const request = (await withdraw(alice, r.alice)).body;
    expect((await task(alice, taskId)).myPendingWithdrawal).toEqual({
      id: request.id,
      assignmentId: r.alice.id,
      version: 1,
    });
    expect((await task(bob, taskId)).myPendingWithdrawal).toBeNull();
    expect((await task(manager, taskId)).myPendingWithdrawal).toBeNull();
    const list = await api(app, alice)
      .get(`/tasks?workspaceId=${workspaceId}`)
      .expect(200);
    expect(list.body.items[0].myPendingWithdrawal).toMatchObject({
      id: request.id,
    });
  });
});
