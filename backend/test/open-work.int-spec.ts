import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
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

describe('WP-025 · Open Work API với PostgreSQL', () => {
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

  /** Team Content gồm manager, alice, bob, dave; carol ở workspace nhưng ngoài team. */
  async function setup(requiredPeople = 1, assignmentMode = 'OPEN_WORK') {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const dave = await user(app, 'dave@example.com', 'Dave');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [alice, bob, dave, carol]) {
      await joinWorkspace(app, manager, member, workspaceId);
    }
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, alice, bob, dave]) {
      await addToTeam(app, manager, teamId, member);
    }
    const role = await api(app, manager)
      .post(`/workspaces/${workspaceId}/roles`)
      .send({ name: 'Copywriter' })
      .expect(201);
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
        assignmentMode,
        requiredRoleIds: [role.body.id],
      })
      .expect(201);
    return {
      manager,
      alice,
      bob,
      dave,
      carol,
      workspaceId,
      teamId,
      roleId: role.body.id as string,
      taskId: task.body.id as string,
    };
  }

  async function version(taskId: string) {
    return (
      await prisma.task.findUniqueOrThrow({
        where: { id: taskId },
        select: { version: true },
      })
    ).version;
  }

  async function open(manager: TestUser, taskId: string, status = 200) {
    return api(app, manager)
      .post(`/tasks/${taskId}/open-work/open`)
      .send({ expectedVersion: await version(taskId) })
      .expect(status);
  }

  async function apply(member: TestUser, taskId: string, status = 201) {
    return api(app, member)
      .post(`/tasks/${taskId}/open-work/requests`)
      .send({ expectedVersion: await version(taskId) })
      .expect(status);
  }

  async function approve(
    manager: TestUser,
    requestId: string,
    taskId: string,
    status: number,
  ) {
    return api(app, manager)
      .post(`/open-work-requests/${requestId}/approve`)
      .send({ expectedVersion: await version(taskId) })
      .expect(status);
  }

  it('mở đăng ký: chỉ task OPEN_WORK, tăng version, ghi audit; mở lần hai trả 422', async () => {
    const direct = await setup(1, 'DIRECT');
    const notOpenWork = await open(direct.manager, direct.taskId, 422);
    expect(notOpenWork.body.error.code).toBe('INVALID_STATE_TRANSITION');
    await clearPublicTables(prisma);

    const { manager, alice, taskId } = await setup();
    const opened = await open(manager, taskId);
    expect(opened.body).toMatchObject({
      version: 2,
      openWork: { state: 'OPEN', closedReason: null, pendingRequestCount: 0 },
      availableActions: expect.arrayContaining(['CLOSE_OPEN_WORK']),
    });
    await open(manager, taskId, 422);
    expect(await auditActions(prisma, taskId)).toEqual([
      'TASK_CREATED',
      'OPEN_WORK_OPENED',
    ]);
    const memberView = await api(app, alice)
      .get(`/tasks/${taskId}`)
      .expect(200);
    expect(memberView.body.availableActions).toEqual([
      'REQUEST_OPEN_WORK',
      'CREATE_COMMENT',
    ]);
  });

  it('Apply: chưa mở trả 422 OPEN_WORK_CLOSED; Pending không giữ slot; trùng trả 409; Role không chặn', async () => {
    const { manager, alice, carol, taskId, roleId } = await setup();
    const closed = await apply(alice, taskId, 422);
    expect(closed.body.error.code).toBe('OPEN_WORK_CLOSED');
    await open(manager, taskId);

    const eligibility = await api(app, alice)
      .get(`/tasks/${taskId}/open-work/eligibility`)
      .expect(200);
    expect(eligibility.body).toEqual({
      canApply: true,
      blockedReason: null,
      matchedRoleIds: [],
      missingRoleIds: [roleId],
      matchedSkillIds: [],
      missingSkillIds: [],
    });

    const created = await apply(alice, taskId);
    expect(created.body).toMatchObject({
      taskId,
      taskTitle: 'Viết bài',
      requesterUserId: alice.id,
      status: 'PENDING',
      decisionReasonCode: null,
    });
    const duplicate = await apply(alice, taskId, 409);
    expect(duplicate.body.error).toMatchObject({
      code: 'UNIQUE_CONFLICT',
      details: { blockedReason: 'DUPLICATE_PENDING' },
    });
    // carol ở ngoài team nên không thấy task.
    await apply(carol, taskId, 404);

    const managerView = await api(app, manager)
      .get(`/tasks/${taskId}`)
      .expect(200);
    expect(managerView.body).toMatchObject({
      occupiedSlots: 0,
      openWork: { state: 'OPEN', pendingRequestCount: 1, occupiedSlots: 0 },
    });
    const aliceView = await api(app, alice).get(`/tasks/${taskId}`).expect(200);
    expect(aliceView.body).toMatchObject({
      myRequestStatus: 'PENDING',
      availableActions: ['WITHDRAW_OPEN_WORK_REQUEST', 'CREATE_COMMENT'],
      openWork: { pendingRequestCount: null },
    });
  });

  it('TEMPORARILY_FULL khi Direct Pending giữ hết chỗ; hủy đề nghị thì về OPEN', async () => {
    const { manager, alice, bob, taskId } = await setup(1);
    await open(manager, taskId);
    const direct = await api(app, manager)
      .post(`/tasks/${taskId}/direct-assignments`)
      .send({ userIds: [bob.id], expectedVersion: await version(taskId) })
      .expect(201);
    const full = await api(app, alice).get(`/tasks/${taskId}`).expect(200);
    expect(full.body.openWork.state).toBe('TEMPORARILY_FULL');
    const rejected = await apply(alice, taskId, 409);
    expect(rejected.body.error).toMatchObject({
      code: 'OPEN_WORK_TEMPORARILY_FULL',
      message: 'Hết suất tạm thời do lời mời chờ xác nhận',
    });
    const eligibility = await api(app, alice)
      .get(`/tasks/${taskId}/open-work/eligibility`)
      .expect(200);
    expect(eligibility.body).toMatchObject({
      canApply: false,
      blockedReason: 'TEMPORARILY_FULL',
    });

    await api(app, manager)
      .post(`/assignments/${direct.body[0].id}/manager-end`)
      .send({ reason: 'Đổi người', expectedVersion: 1 })
      .expect(200);
    const reopened = await api(app, alice).get(`/tasks/${taskId}`).expect(200);
    expect(reopened.body.openWork.state).toBe('OPEN');
    await apply(alice, taskId);
  });

  it('Approve tạo R ACCEPTED ngay; đủ người thì đóng FILLED và reject Pending còn lại', async () => {
    const { manager, alice, bob, dave, roleId, taskId } = await setup(2);
    await open(manager, taskId);
    const forAlice = (await apply(alice, taskId)).body;
    const forBob = (await apply(bob, taskId)).body;
    const forDave = (await apply(dave, taskId)).body;

    await api(app, manager)
      .post(`/open-work-requests/${forAlice.id}/approve`)
      .send({ expectedVersion: 99 })
      .expect(409);
    const first = await api(app, manager)
      .post(`/open-work-requests/${forAlice.id}/approve`)
      .send({ expectedVersion: await version(taskId), taskRoleId: roleId })
      .expect(200);
    expect(first.body).toMatchObject({
      request: {
        status: 'APPROVED',
        decidedByUserId: manager.id,
        decidedAt: expect.any(String),
      },
      assignment: {
        userId: alice.id,
        status: 'ACCEPTED',
        source: 'OPEN_WORK',
        openWorkRequestId: forAlice.id,
        taskRoleName: 'Copywriter',
      },
    });
    let task = await api(app, manager).get(`/tasks/${taskId}`).expect(200);
    expect(task.body.openWork).toMatchObject({
      state: 'OPEN',
      acceptedCount: 1,
      pendingRequestCount: 2,
    });

    await approve(manager, forBob.id, taskId, 200);
    task = await api(app, manager).get(`/tasks/${taskId}`).expect(200);
    expect(task.body).toMatchObject({
      status: 'TO_DO',
      responsibleUserIds: [alice.id, bob.id],
      openWork: {
        state: 'CLOSED',
        closedReason: 'FILLED',
        acceptedCount: 2,
        pendingRequestCount: 0,
      },
    });
    const daveRequest = await prisma.openWorkRequest.findUniqueOrThrow({
      where: { id: forDave.id },
    });
    expect(daveRequest).toMatchObject({
      status: 'REJECTED',
      decisionReasonCode: 'FILLED',
      decidedByUserId: null,
    });
    const late = await approve(manager, forDave.id, taskId, 422);
    expect(late.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('hai lượt duyệt đồng thời tranh 1 slot: đúng một lượt thành công', async () => {
    const { manager, alice, bob, taskId } = await setup(1);
    await open(manager, taskId);
    const ids = [
      (await apply(alice, taskId)).body.id,
      (await apply(bob, taskId)).body.id,
    ];
    const expectedVersion = await version(taskId);
    const results = await Promise.all(
      ids.map((id) =>
        api(app, manager)
          .post(`/open-work-requests/${id}/approve`)
          .send({ expectedVersion }),
      ),
    );
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(
      await prisma.assignment.count({
        where: { taskId, status: 'ACCEPTED', endedAt: null },
      }),
    ).toBe(1);
  });

  it('Reject cần lý do; Withdraw chỉ người gửi; Manager đóng thì reject Pending, mở lại được khi còn thiếu R', async () => {
    const { manager, alice, bob, dave, workspaceId, taskId } = await setup(1);
    await open(manager, taskId);
    const forAlice = (await apply(alice, taskId)).body;
    const forBob = (await apply(bob, taskId)).body;
    const forDave = (await apply(dave, taskId)).body;

    await api(app, manager)
      .post(`/open-work-requests/${forAlice.id}/reject`)
      .send({ reason: ' ' })
      .expect(400);
    const rejected = await api(app, manager)
      .post(`/open-work-requests/${forAlice.id}/reject`)
      .send({ reason: 'Chưa phù hợp' })
      .expect(200);
    expect(rejected.body).toMatchObject({
      status: 'REJECTED',
      decisionReasonCode: 'MANAGER_REJECTED',
      decisionReason: 'Chưa phù hợp',
    });
    await api(app, alice)
      .post(`/open-work-requests/${forBob.id}/reject`)
      .send({ reason: 'x' })
      .expect(403);

    await api(app, alice)
      .post(`/open-work-requests/${forBob.id}/withdraw`)
      .expect(403);
    const withdrawn = await api(app, bob)
      .post(`/open-work-requests/${forBob.id}/withdraw`)
      .expect(200);
    expect(withdrawn.body).toMatchObject({
      status: 'WITHDRAWN',
      withdrawnAt: expect.any(String),
    });
    await api(app, bob)
      .post(`/open-work-requests/${forBob.id}/withdraw`)
      .expect(422);

    const queue = await api(app, manager)
      .get(`/workspaces/${workspaceId}/open-work-requests?status=PENDING`)
      .expect(200);
    expect(queue.body).toMatchObject({ total: 1, items: [{ id: forDave.id }] });
    await api(app, alice)
      .get(`/workspaces/${workspaceId}/open-work-requests`)
      .expect(403);
    const aliceOnTask = await api(app, alice)
      .get(`/tasks/${taskId}/open-work/requests`)
      .expect(200);
    expect(aliceOnTask.body).toMatchObject({
      total: 1,
      items: [{ id: forAlice.id }],
    });
    const mine = await api(app, bob)
      .get(`/open-work-requests?status=WITHDRAWN&taskId=${taskId}`)
      .expect(200);
    expect(mine.body.total).toBe(1);

    const closed = await api(app, manager)
      .post(`/tasks/${taskId}/open-work/close`)
      .send({ expectedVersion: await version(taskId) })
      .expect(200);
    expect(closed.body.openWork).toMatchObject({
      state: 'CLOSED',
      closedReason: 'MANAGER_CLOSED',
      pendingRequestCount: 0,
    });
    expect(
      await prisma.openWorkRequest.findUniqueOrThrow({
        where: { id: forDave.id },
      }),
    ).toMatchObject({
      status: 'REJECTED',
      decisionReasonCode: 'MANAGER_CLOSED',
      decisionReason: 'Manager đóng đăng ký',
      decidedByUserId: manager.id,
    });
    await apply(dave, taskId, 422);
    const reopened = await open(manager, taskId);
    expect(reopened.body.openWork).toMatchObject({
      state: 'OPEN',
      closedReason: null,
    });
  });

  it('giảm requiredPeople xuống bằng số R: đóng FILLED, reject Pending cùng transaction; tăng lại không tự mở (C50-RV02)', async () => {
    const { manager, alice, bob, taskId } = await setup(3);
    await open(manager, taskId);
    const forAlice = (await apply(alice, taskId)).body;
    const forBob = (await apply(bob, taskId)).body;
    await approve(manager, forAlice.id, taskId, 200);

    const setRequired = async (requiredPeople: number) =>
      api(app, manager)
        .patch(`/tasks/${taskId}/required-people`)
        .send({ requiredPeople, expectedVersion: await version(taskId) })
        .expect(200);
    const reduced = await setRequired(1);
    expect(reduced.body).toMatchObject({
      requiredPeople: 1,
      openWork: {
        state: 'CLOSED',
        closedReason: 'FILLED',
        acceptedCount: 1,
        pendingRequestCount: 0,
      },
    });
    expect(
      await prisma.openWorkRequest.findUniqueOrThrow({
        where: { id: forBob.id },
      }),
    ).toMatchObject({
      status: 'REJECTED',
      decisionReasonCode: 'FILLED',
      decidedByUserId: null,
    });
    const raised = await setRequired(3);
    expect(raised.body.openWork).toMatchObject({
      state: 'CLOSED',
      closedReason: 'FILLED',
    });
  });

  it('GET /tasks lọc openWorkState theo trạng thái thực tế, trước phân trang, đúng ACL (C50-RV01)', async () => {
    const { manager, bob, carol, workspaceId, teamId, taskId } = await setup();
    const create = async (title: string) =>
      (
        await api(app, manager)
          .post('/tasks')
          .send({
            teamId,
            title,
            accountableUserId: manager.id,
            priority: 'MEDIUM',
            deadlineAt: '2026-12-14T10:00:00Z',
            deadlineType: 'FLEXIBLE',
            requiredPeople: 1,
            assignmentMode: 'OPEN_WORK',
          })
          .expect(201)
      ).body.id as string;
    const notOpened = await create('Chưa mở');
    const full = await create('Tạm đầy');
    const closed = await create('Đã đóng');
    await open(manager, taskId);
    await open(manager, full);
    await api(app, manager)
      .post(`/tasks/${full}/direct-assignments`)
      .send({ userIds: [bob.id], expectedVersion: await version(full) })
      .expect(201);
    await open(manager, closed);
    await api(app, manager)
      .post(`/tasks/${closed}/open-work/close`)
      .send({ expectedVersion: await version(closed) })
      .expect(200);

    const ids = async (state: string, caller = manager, extra = '') => {
      const res = await api(app, caller)
        .get(
          `/tasks?workspaceId=${workspaceId}&assignmentMode=OPEN_WORK&openWorkState=${state}${extra}`,
        )
        .expect(200);
      return {
        total: res.body.total as number,
        ids: res.body.items.map((t: { id: string }) => t.id) as string[],
      };
    };
    expect(await ids('OPEN', manager, '&pageSize=1')).toEqual({
      total: 1,
      ids: [taskId],
    });
    expect(await ids('TEMPORARILY_FULL')).toEqual({ total: 1, ids: [full] });
    expect(await ids('CLOSED')).toEqual({ total: 1, ids: [closed] });
    expect(await ids('NOT_OPENED')).toEqual({ total: 1, ids: [notOpened] });
    expect((await ids('OPEN', bob)).total).toBe(1);
    expect((await ids('OPEN', carol)).total).toBe(0);
  });
});
