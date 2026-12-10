import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { AssignmentService } from '../src/assignment/assignment.service.js';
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

describe('WP-024A · Direct Assignment với PostgreSQL', () => {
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

  /** Team Content gồm manager, alice, bob; carol ở workspace nhưng ngoài team. */
  async function setup(requiredPeople = 1) {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [alice, bob, carol]) {
      await joinWorkspace(app, manager, member, workspaceId);
    }
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, alice, bob]) {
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
    return {
      manager,
      alice,
      bob,
      carol,
      workspaceId,
      teamId,
      taskId: task.body.id as string,
    };
  }

  async function taskVersion(taskId: string) {
    return (
      await prisma.task.findUniqueOrThrow({
        where: { id: taskId },
        select: { version: true },
      })
    ).version;
  }

  /** Gửi Direct Assignment với version task hiện tại và kiểm status trả về. */
  async function assign(
    manager: TestUser,
    taskId: string,
    userIds: string[],
    status: number,
  ) {
    return api(app, manager)
      .post(`/tasks/${taskId}/direct-assignments`)
      .send({ userIds, expectedVersion: await taskVersion(taskId) })
      .expect(status);
  }

  function accept(
    member: TestUser,
    assignment: { id: string; version: number },
  ) {
    return api(app, member)
      .post(`/assignments/${assignment.id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: assignment.version });
  }

  describe('POST /tasks/{taskId}/direct-assignments', () => {
    it('tạo đề nghị PENDING giữ slot, tăng version task, ghi audit; người nhận thấy và có action phản hồi', async () => {
      const { manager, alice, workspaceId, taskId } = await setup();
      const created = await assign(manager, taskId, [alice.id], 201);
      expect(created.body).toEqual([
        expect.objectContaining({
          taskId,
          taskTitle: 'Viết bài',
          userId: alice.id,
          assignedByUserId: manager.id,
          status: 'PENDING_ACCEPTANCE',
          source: 'DIRECT',
          taskRoleId: null,
          endedAt: null,
          endedReason: null,
          version: 1,
        }),
      ]);
      expect(await auditActions(prisma, created.body[0].id)).toEqual([
        'ASSIGNMENT_CREATED',
      ]);

      const task = await api(app, alice).get(`/tasks/${taskId}`).expect(200);
      expect(task.body).toMatchObject({
        version: 2,
        occupiedSlots: 1,
        responsibleUserIds: [],
        openWork: { acceptedCount: 0, occupiedSlots: 1 },
        availableActions: ['RESPOND_TO_ASSIGNMENT', 'CREATE_COMMENT'],
      });
      const managerView = await api(app, manager)
        .get(`/tasks/${taskId}`)
        .expect(200);
      expect(managerView.body.availableActions).toEqual([
        'EDIT_TASK',
        'UPDATE_REQUIRED_PEOPLE',
        'END_ASSIGNMENT',
        'UPDATE_TASK_ROLE',
        'TRANSFER_ACCOUNTABILITY',
        'UPDATE_RACI_CONTACTS',
        'CREATE_WORK_UPDATE',
        'CREATE_COMMENT',
        'ADD_DEPENDENCY',
      ]);

      const mine = await api(app, alice)
        .get(
          `/assignments?workspaceId=${workspaceId}&status=PENDING_ACCEPTANCE&active=true`,
        )
        .expect(200);
      expect(mine.body).toMatchObject({ total: 1, items: [{ taskId }] });
      const list = await api(app, manager)
        .get(`/tasks/${taskId}/assignments`)
        .expect(200);
      expect(list.body.total).toBe(1);
    });

    it('vượt requiredPeople trả 409 CAPACITY_EXCEEDED; người đã có đề nghị trả 409 UNIQUE_CONFLICT', async () => {
      const { manager, alice, bob, taskId } = await setup(1);
      const tooMany = await assign(manager, taskId, [alice.id, bob.id], 409);
      expect(tooMany.body.error).toMatchObject({
        code: 'CAPACITY_EXCEEDED',
        details: { requiredPeople: 1, occupiedSlots: 0, requested: 2 },
      });
      await assign(manager, taskId, [alice.id], 201);
      const duplicate = await assign(manager, taskId, [alice.id], 409);
      expect(duplicate.body.error).toMatchObject({
        code: 'UNIQUE_CONFLICT',
        details: { conflictingUserIds: [alice.id] },
      });
      const full = await assign(manager, taskId, [bob.id], 409);
      expect(full.body.error.code).toBe('CAPACITY_EXCEEDED');
    });

    it('người ngoài team trả 400, Member gọi trả 403, version cũ trả 409', async () => {
      const { manager, alice, carol, taskId } = await setup();
      const outside = await assign(manager, taskId, [carol.id], 400);
      expect(outside.body.error.details).toMatchObject({
        invalidUserIds: [carol.id],
      });
      await api(app, alice)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({ userIds: [alice.id], expectedVersion: 1 })
        .expect(403);
      const stale = await api(app, manager)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({ userIds: [alice.id], expectedVersion: 99 })
        .expect(409);
      expect(stale.body.error).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { currentVersion: 1 },
      });
      await api(app, manager)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({ userIds: [], expectedVersion: 1 })
        .expect(400);
    });

    it('hai request đồng thời tranh một slot: đúng một request thành công', async () => {
      const { manager, alice, bob, taskId } = await setup(1);
      const results = await Promise.all(
        [alice.id, bob.id].map((id) =>
          api(app, manager)
            .post(`/tasks/${taskId}/direct-assignments`)
            .send({ userIds: [id], expectedVersion: 1 }),
        ),
      );
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      expect(
        await prisma.assignment.count({ where: { taskId, endedAt: null } }),
      ).toBe(1);
    });
  });

  describe('POST /assignments/{assignmentId}/respond', () => {
    it('Accept tạo R nhưng không Start task; chỉ người nhận được phản hồi', async () => {
      const { manager, alice, bob, taskId } = await setup();
      const [pending] = (await assign(manager, taskId, [alice.id], 201)).body;
      await accept(bob, pending).expect(403);
      await api(app, alice)
        .post(`/assignments/${pending.id}/respond`)
        .send({ response: 'ACCEPTED', reason: 'ok', expectedVersion: 1 })
        .expect(400);
      await api(app, alice)
        .post(`/assignments/${pending.id}/respond`)
        .send({ response: 'ACCEPTED', expectedVersion: 5 })
        .expect(409);

      const accepted = await accept(alice, pending).expect(200);
      expect(accepted.body).toMatchObject({
        status: 'ACCEPTED',
        respondedAt: expect.any(String),
        endedAt: null,
        version: 2,
      });
      const task = await api(app, manager).get(`/tasks/${taskId}`).expect(200);
      expect(task.body).toMatchObject({
        status: 'TO_DO',
        startedAt: null,
        responsibleUserIds: [alice.id],
        responsibleUsers: [
          {
            assignmentId: pending.id,
            userId: alice.id,
            displayName: 'Alice',
            taskRoleName: null,
            confirmedAt: null,
          },
        ],
        openWork: { acceptedCount: 1, occupiedSlots: 1 },
      });
      const again = await accept(alice, accepted.body).expect(422);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
      expect(await auditActions(prisma, pending.id)).toEqual([
        'ASSIGNMENT_CREATED',
        'ASSIGNMENT_ACCEPTED',
      ]);
    });

    it('Decline không cần lý do, trả slot; có lý do thì lưu; lý do rỗng trả 400', async () => {
      const { manager, alice, bob, taskId } = await setup(2);
      const [forAlice, forBob] = (
        await assign(manager, taskId, [alice.id, bob.id], 201)
      ).body;
      const declined = await api(app, alice)
        .post(`/assignments/${forAlice.id}/respond`)
        .send({ response: 'DECLINED', expectedVersion: 1 })
        .expect(200);
      expect(declined.body).toMatchObject({
        status: 'DECLINED',
        responseReason: null,
        endedReason: 'DECLINED',
        endedByUserId: alice.id,
        endedAt: expect.any(String),
      });
      await api(app, bob)
        .post(`/assignments/${forBob.id}/respond`)
        .send({ response: 'DECLINED', reason: '  ', expectedVersion: 1 })
        .expect(400);
      const withReason = await api(app, bob)
        .post(`/assignments/${forBob.id}/respond`)
        .send({
          response: 'DECLINED',
          reason: 'Đang kín lịch',
          expectedVersion: 1,
        })
        .expect(200);
      expect(withReason.body.responseReason).toBe('Đang kín lịch');
      const task = await api(app, manager).get(`/tasks/${taskId}`).expect(200);
      expect(task.body.occupiedSlots).toBe(0);
    });

    it('task đang REVIEW trả 422 ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW', async () => {
      const { manager, alice, taskId } = await setup();
      const [pending] = (await assign(manager, taskId, [alice.id], 201)).body;
      await prisma.task.update({
        where: { id: taskId },
        data: { status: 'REVIEW', currentReviewSince: new Date() },
      });
      const response = await accept(alice, pending).expect(422);
      expect(response.body.error.code).toBe(
        'ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW',
      );
    });
  });

  describe('POST /assignments/{assignmentId}/manager-end', () => {
    it('hủy đề nghị chờ giữ status PENDING, kết thúc R cuối trả 422, kết thúc R khi còn R khác được', async () => {
      const { manager, alice, bob, taskId } = await setup(2);
      const [forAlice, forBob] = (
        await assign(manager, taskId, [alice.id, bob.id], 201)
      ).body;
      await api(app, manager)
        .post(`/assignments/${forBob.id}/manager-end`)
        .send({ expectedVersion: 1 })
        .expect(400);
      const cancelled = await api(app, manager)
        .post(`/assignments/${forBob.id}/manager-end`)
        .send({ reason: 'Đổi kế hoạch', expectedVersion: 1 })
        .expect(200);
      expect(cancelled.body).toMatchObject({
        status: 'PENDING_ACCEPTANCE',
        endedReason: 'CANCELLED_BY_MANAGER',
        endedByUserId: manager.id,
      });

      const aliceR = (await accept(alice, forAlice).expect(200)).body;
      const last = await api(app, manager)
        .post(`/assignments/${aliceR.id}/manager-end`)
        .send({ reason: 'Thử', expectedVersion: aliceR.version })
        .expect(422);
      expect(last.body.error.code).toBe('RESPONSIBILITY_REQUIRED');

      const [again] = (await assign(manager, taskId, [bob.id], 201)).body;
      await accept(bob, again).expect(200);
      const ended = await api(app, manager)
        .post(`/assignments/${aliceR.id}/manager-end`)
        .send({ reason: 'Chuyển việc', expectedVersion: aliceR.version })
        .expect(200);
      expect(ended.body.endedReason).toBe('ENDED_BY_MANAGER');
      await api(app, alice)
        .post(`/assignments/${again.id}/manager-end`)
        .send({ reason: 'x', expectedVersion: 2 })
        .expect(403);
      expect(await auditActions(prisma, aliceR.id)).toEqual([
        'ASSIGNMENT_CREATED',
        'ASSIGNMENT_ACCEPTED',
        'ASSIGNMENT_ENDED',
      ]);
    });
  });

  describe('PATCH /assignments/{assignmentId}/task-role', () => {
    it('đổi Task Role cần lý do, ghi audit; no-op giữ version; role khác workspace trả 400', async () => {
      const { manager, alice, workspaceId, taskId } = await setup();
      const role = await api(app, manager)
        .post(`/workspaces/${workspaceId}/roles`)
        .send({ name: 'Copywriter' })
        .expect(201);
      const otherWorkspace = await createWorkspace(app, manager, 'Khác');
      const foreign = await api(app, manager)
        .post(`/workspaces/${otherWorkspace}/roles`)
        .send({ name: 'Designer' })
        .expect(201);
      const [pending] = (await assign(manager, taskId, [alice.id], 201)).body;

      await api(app, manager)
        .patch(`/assignments/${pending.id}/task-role`)
        .send({ taskRoleId: foreign.body.id, reason: 'x', expectedVersion: 1 })
        .expect(400);
      const changed = await api(app, manager)
        .patch(`/assignments/${pending.id}/task-role`)
        .send({
          taskRoleId: role.body.id,
          reason: 'Phụ trách nội dung',
          expectedVersion: 1,
        })
        .expect(200);
      expect(changed.body).toMatchObject({
        taskRoleId: role.body.id,
        taskRoleName: 'Copywriter',
        version: 2,
      });
      const noop = await api(app, manager)
        .patch(`/assignments/${pending.id}/task-role`)
        .send({
          taskRoleId: role.body.id,
          reason: 'Lặp lại',
          expectedVersion: 2,
        })
        .expect(200);
      expect(noop.body.version).toBe(2);
      const log = await prisma.auditLog.findFirstOrThrow({
        where: { objectId: pending.id, action: 'ASSIGNMENT_TASK_ROLE_CHANGED' },
      });
      expect(log).toMatchObject({
        reason: 'Phụ trách nội dung',
        beforeValue: { taskRoleId: null, version: 1 },
        afterValue: { taskRoleId: role.body.id, version: 2 },
      });
      // Role đang là Task Role thì không xóa được.
      await api(app, manager).delete(`/roles/${role.body.id}`).expect(409);
    });
  });

  it('PATCH required-people không giảm dưới occupiedSlots (C34-06.5)', async () => {
    const { manager, alice, bob, taskId } = await setup(2);
    await assign(manager, taskId, [alice.id, bob.id], 201);
    const response = await api(app, manager)
      .patch(`/tasks/${taskId}/required-people`)
      .send({ requiredPeople: 1, expectedVersion: await taskVersion(taskId) })
      .expect(409);
    expect(response.body.error).toMatchObject({
      code: 'CAPACITY_EXCEEDED',
      details: { occupiedSlots: 2 },
    });
  });

  it('isActiveResponsible (adapter AI_ASSIGNMENT_ACCESS) chỉ true với R Accepted chưa kết thúc', async () => {
    const { manager, alice, bob, workspaceId, taskId } = await setup(2);
    const [forAlice] = (await assign(manager, taskId, [alice.id, bob.id], 201))
      .body;
    await accept(alice, forAlice).expect(200);
    const service = app.get(AssignmentService);
    const check = (userId: string, ws = workspaceId) =>
      prisma.$transaction((tx) =>
        service.isActiveResponsible(tx, { workspaceId: ws, taskId, userId }),
      );
    expect(await check(alice.id)).toBe(true);
    expect(await check(bob.id)).toBe(false);
    expect(await check(manager.id)).toBe(false);
    expect(await check(alice.id, '00000000-0000-4000-8000-000000000000')).toBe(
      false,
    );
  });

  it('GET /tasks lọc responsibleUserId theo R Accepted chưa kết thúc, đúng ACL và phân trang (C44-RV01)', async () => {
    const { manager, alice, bob, carol, workspaceId, teamId, taskId } =
      await setup(2);
    await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title: 'Task không có R',
        accountableUserId: manager.id,
        priority: 'LOW',
        deadlineAt: '2026-12-10T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople: 1,
        assignmentMode: 'DIRECT',
      })
      .expect(201);
    const [forAlice, forBob] = (
      await assign(manager, taskId, [alice.id, bob.id], 201)
    ).body;
    const aliceR = (await accept(alice, forAlice).expect(200)).body;
    const list = (caller: TestUser, userId: string, extra = '') =>
      api(app, caller)
        .get(
          `/tasks?workspaceId=${workspaceId}&responsibleUserId=${userId}${extra}`,
        )
        .expect(200);

    const byAlice = await list(manager, alice.id, '&page=1&pageSize=1');
    expect(byAlice.body).toMatchObject({ total: 1, page: 1, pageSize: 1 });
    expect(byAlice.body.items.map((t: { id: string }) => t.id)).toEqual([
      taskId,
    ]);
    // PENDING chưa phải R.
    expect((await list(manager, bob.id)).body.total).toBe(0);
    // Member thấy task của team mình; carol ngoài team không thấy task nào.
    expect((await list(bob, alice.id)).body.total).toBe(1);
    expect((await list(carol, alice.id)).body.total).toBe(0);

    await accept(bob, forBob).expect(200);
    await api(app, manager)
      .post(`/assignments/${aliceR.id}/manager-end`)
      .send({ reason: 'Chuyển việc', expectedVersion: aliceR.version })
      .expect(200);
    expect((await list(manager, alice.id)).body.total).toBe(0);
    expect((await list(manager, bob.id)).body.total).toBe(1);
  });
});
