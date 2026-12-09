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

interface Ref {
  id: string;
  version: number;
}

describe('WP-036 · Progress, effort, blocker, comment, Work Update và dependency với PostgreSQL', () => {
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

  /**
   * Team Content: manager (A), boss (Manager thứ hai), alice và bob là R Accepted, carol trong team nhưng không phải R,
   * outsider ở workspace nhưng ngoài team. Team Design cùng workspace để thử dependency khác team.
   */
  async function setup(options: { started?: boolean; estimate?: number } = {}) {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const boss = await user(app, 'boss@example.com', 'Sếp');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const outsider = await user(app, 'out@example.com', 'Outsider');
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [boss, alice, bob, carol, outsider]) {
      await joinWorkspace(app, manager, member, workspaceId);
    }
    await api(app, manager)
      .patch(`/workspaces/${workspaceId}/members/${boss.id}`)
      .send({ role: 'MANAGER' })
      .expect(200);
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    const designTeamId = await createTeam(app, manager, workspaceId, 'Design');
    for (const member of [manager, boss, alice, bob, carol]) {
      await addToTeam(app, manager, teamId, member);
    }
    await addToTeam(app, manager, designTeamId, manager);
    const taskId = await newTask(manager, teamId, 'Viết bài', options.estimate);
    const offers = (
      await api(app, manager)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({ userIds: [alice.id, bob.id], expectedVersion: 1 })
        .expect(201)
    ).body as Ref[];
    const r: Record<'alice' | 'bob', Ref> = {} as never;
    for (const [i, [name, who]] of (
      [
        ['alice', alice],
        ['bob', bob],
      ] as const
    ).entries()) {
      r[name] = (
        await api(app, who)
          .post(`/assignments/${offers[i].id}/respond`)
          .send({ response: 'ACCEPTED', expectedVersion: 1 })
          .expect(200)
      ).body;
    }
    if (options.started) await start(manager, taskId);
    return {
      manager,
      boss,
      alice,
      bob,
      carol,
      outsider,
      workspaceId,
      teamId,
      designTeamId,
      taskId,
      r,
    };
  }

  async function newTask(
    manager: TestUser,
    teamId: string,
    title: string,
    effortEstimateHours?: number,
  ) {
    return (
      await api(app, manager)
        .post('/tasks')
        .send({
          teamId,
          title,
          accountableUserId: manager.id,
          priority: 'MEDIUM',
          deadlineAt: '2027-01-15T10:00:00Z',
          deadlineType: 'FLEXIBLE',
          requiredPeople: 2,
          assignmentMode: 'DIRECT',
          ...(effortEstimateHours === undefined ? {} : { effortEstimateHours }),
        })
        .expect(201)
    ).body.id as string;
  }

  async function task(caller: TestUser, taskId: string) {
    return (await api(app, caller).get(`/tasks/${taskId}`).expect(200)).body;
  }

  async function start(caller: TestUser, taskId: string, status = 200) {
    const { version } = await task(caller, taskId);
    return api(app, caller)
      .post(`/tasks/${taskId}/start`)
      .send({ expectedVersion: version })
      .expect(status);
  }

  async function setProgress(
    caller: TestUser,
    taskId: string,
    progress: number,
    status = 201,
  ) {
    const { version } = await task(caller, taskId);
    return api(app, caller)
      .post(`/tasks/${taskId}/progress-updates`)
      .send({ progress, expectedVersion: version })
      .expect(status);
  }

  async function assignmentVersion(id: string) {
    return (await prisma.assignment.findUniqueOrThrow({ where: { id } }))
      .version;
  }

  async function r13(taskId: string) {
    return prisma.task.findUniqueOrThrow({
      where: { id: taskId },
      select: {
        lastQualifyingActivityAt: true,
        lastQualifyingActivityType: true,
      },
    });
  }

  async function openBlocker(caller: TestUser, taskId: string) {
    return (
      await api(app, caller)
        .post(`/tasks/${taskId}/blockers`)
        .send({ cause: 'Chờ số liệu', impact: 'Chưa viết được phần 2' })
        .expect(201)
    ).body.blocker.id as string;
  }

  it('progress: R và Manager cập nhật khi IN_PROGRESS, đổi thật thì reset R13; giá trị trùng là no-op; người khác 403', async () => {
    const { manager, alice, carol, taskId } = await setup();
    await setProgress(alice, taskId, 20, 422);
    await start(manager, taskId);

    const first = await setProgress(alice, taskId, 20);
    expect(first.body.update).toMatchObject({
      progress: 20,
      authorUserId: alice.id,
    });
    expect(first.body.task).toMatchObject({ progress: 20 });
    expect((await r13(taskId)).lastQualifyingActivityType).toBe(
      'PROGRESS_CHANGED',
    );
    const versionAfter = first.body.task.version as number;

    const same = await setProgress(alice, taskId, 20);
    expect(same.body.update).toBeNull();
    expect(same.body.task.version).toBe(versionAfter);

    await setProgress(manager, taskId, 40);
    await setProgress(carol, taskId, 50, 403);
    await api(app, alice)
      .post(`/tasks/${taskId}/progress-updates`)
      .send({ progress: 60, expectedVersion: 1 })
      .expect(409);
    await api(app, alice)
      .post(`/tasks/${taskId}/progress-updates`)
      .send({ progress: 101, expectedVersion: versionAfter })
      .expect(400);

    const history = await api(app, carol)
      .get(`/tasks/${taskId}/progress-updates`)
      .expect(200);
    expect(history.body.total).toBe(2);
    expect(
      history.body.items.map((u: { progress: number }) => u.progress),
    ).toEqual([40, 20]);
  });

  it('can thiệp của Manager: cần reason, không reset R13, intervention lấy từ audit; Member 403; không đổi gì trả 400', async () => {
    const { manager, alice, taskId } = await setup({ started: true });
    await setProgress(alice, taskId, 30);
    const before = await r13(taskId);
    const { version } = await task(manager, taskId);

    await api(app, alice)
      .post(`/tasks/${taskId}/management-interventions`)
      .send({ reason: 'Rà soát', progress: 50, expectedVersion: version })
      .expect(403);
    await api(app, manager)
      .post(`/tasks/${taskId}/management-interventions`)
      .send({ reason: '  ', progress: 50, expectedVersion: version })
      .expect(400);
    await api(app, manager)
      .post(`/tasks/${taskId}/management-interventions`)
      .send({ reason: 'Không đổi', progress: 30, expectedVersion: version })
      .expect(400);

    const res = await api(app, manager)
      .post(`/tasks/${taskId}/management-interventions`)
      .send({
        reason: 'Rà soát sau họp',
        progress: 50,
        effortActualHours: 4.5,
        expectedVersion: version,
      })
      .expect(200);
    expect(res.body.intervention).toMatchObject({
      progressBefore: 30,
      progressAfter: 50,
      effortActualHoursBefore: null,
      effortActualHoursAfter: 4.5,
      reason: 'Rà soát sau họp',
    });
    expect(res.body.task).toMatchObject({
      progress: 50,
      effortActualHours: 4.5,
    });
    const audit = await prisma.auditLog.findUniqueOrThrow({
      where: { id: res.body.intervention.id },
    });
    expect(audit.action).toBe('TASK_MANAGER_INTERVENTION');
    expect(await r13(taskId)).toEqual(before);
  });

  it('effort: tổng phân bổ không vượt estimate của task; remaining do chủ R hoặc Manager kèm reason; không reset R13', async () => {
    const { manager, alice, bob, carol, r, taskId } = await setup({
      started: true,
      estimate: 10,
    });
    const allocate = (
      caller: TestUser,
      id: string,
      estimateHours: number | null,
      version: number,
    ) =>
      api(app, caller)
        .patch(`/assignments/${id}/effort-allocation`)
        .send({ estimateHours, expectedVersion: version });

    await allocate(
      alice,
      r.alice.id,
      6,
      await assignmentVersion(r.alice.id),
    ).expect(403);
    const a = await allocate(
      manager,
      r.alice.id,
      6,
      await assignmentVersion(r.alice.id),
    ).expect(200);
    expect(a.body.effortEstimateHours).toBe(6);
    const over = await allocate(
      manager,
      r.bob.id,
      4.01,
      await assignmentVersion(r.bob.id),
    ).expect(422);
    expect(over.body.error.code).toBe('EFFORT_ALLOCATION_EXCEEDED');
    await allocate(
      manager,
      r.bob.id,
      4,
      await assignmentVersion(r.bob.id),
    ).expect(200);
    expect((await task(manager, taskId)).unallocatedEffortHours).toBe(0);
    // C52-RV02: PATCH task không hạ estimate dưới tổng allocation 10h, không đặt null khi còn allocation dương.
    for (const effortEstimateHours of [9.99, null]) {
      const { version } = await task(manager, taskId);
      const lowered = await api(app, manager)
        .patch(`/tasks/${taskId}`)
        .send({ effortEstimateHours, expectedVersion: version })
        .expect(422);
      expect(lowered.body.error).toMatchObject({
        code: 'EFFORT_ALLOCATION_EXCEEDED',
        details: { allocatedHours: 10 },
      });
    }
    const raised = await api(app, manager)
      .patch(`/tasks/${taskId}`)
      .send({
        effortEstimateHours: 12,
        expectedVersion: (await task(manager, taskId)).version,
      })
      .expect(200);
    expect(raised.body).toMatchObject({
      effortEstimateHours: 12,
      unallocatedEffortHours: 2,
    });
    await api(app, manager)
      .patch(`/tasks/${taskId}`)
      .send({ effortEstimateHours: 10, expectedVersion: raised.body.version })
      .expect(200);
    await allocate(manager, r.alice.id, null, 1).expect(409);

    const before = await r13(taskId);
    const remaining = (
      caller: TestUser,
      id: string,
      body: Record<string, unknown>,
    ) =>
      api(app, caller).patch(`/assignments/${id}/remaining-effort`).send(body);
    await remaining(alice, r.alice.id, {
      remainingEffortHours: 3,
      expectedVersion: await assignmentVersion(r.alice.id),
    }).expect(200);
    await remaining(carol, r.bob.id, {
      remainingEffortHours: 1,
      expectedVersion: await assignmentVersion(r.bob.id),
    }).expect(403);
    await remaining(manager, r.bob.id, {
      remainingEffortHours: 0,
      expectedVersion: await assignmentVersion(r.bob.id),
    }).expect(400);
    const byManager = await remaining(manager, r.bob.id, {
      remainingEffortHours: 0,
      reason: 'Bob báo xong phần của mình',
      expectedVersion: await assignmentVersion(r.bob.id),
    }).expect(200);
    expect(byManager.body.remainingEffortHours).toBe(0);
    expect(await r13(taskId)).toEqual(before);
    expect(await auditActions(prisma, r.bob.id)).toEqual(
      expect.arrayContaining([
        'ASSIGNMENT_EFFORT_ALLOCATED',
        'ASSIGNMENT_REMAINING_EFFORT_UPDATED',
      ]),
    );
    void bob;
  });

  it('blocker: chỉ R báo khi IN_PROGRESS/BLOCKED, tăng version task, chặn gửi Review; chủ R resolve, Manager không resolve thay', async () => {
    const { manager, alice, carol, taskId } = await setup();
    await api(app, alice)
      .post(`/tasks/${taskId}/blockers`)
      .send({ cause: 'x', impact: 'y' })
      .expect(422);
    await start(manager, taskId);
    await api(app, carol)
      .post(`/tasks/${taskId}/blockers`)
      .send({ cause: 'x', impact: 'y' })
      .expect(403);
    const { version } = await task(manager, taskId);
    const created = await api(app, alice)
      .post(`/tasks/${taskId}/blockers`)
      .send({ cause: 'Chờ số liệu', impact: 'Chưa viết phần 2' })
      .expect(201);
    expect(created.body.task).toMatchObject({
      version: version + 1,
      openBlockerCount: 1,
      status: 'IN_PROGRESS',
    });
    expect(created.body.task.availableActions).not.toContain('SUBMIT_REVIEW');
    const blockerId = created.body.blocker.id as string;

    await api(app, manager)
      .post(`/blockers/${blockerId}/resolve`)
      .send({})
      .expect(403);
    const resolved = await api(app, alice)
      .post(`/blockers/${blockerId}/resolve`)
      .send({ resolutionNote: 'Đã có số liệu' })
      .expect(200);
    expect(resolved.body.blocker).toMatchObject({
      status: 'RESOLVED',
      resolvedByUserId: alice.id,
      resolutionNote: 'Đã có số liệu',
    });
    expect(resolved.body.task).toMatchObject({
      openBlockerCount: 0,
      status: 'IN_PROGRESS',
    });
    await api(app, alice)
      .post(`/blockers/${blockerId}/resolve`)
      .send({})
      .expect(422);

    const list = await api(app, carol)
      .get(`/tasks/${taskId}/blockers`)
      .expect(200);
    expect(list.body.total).toBe(1);
    expect(await auditActions(prisma, blockerId)).toEqual([
      'BLOCKER_OPENED',
      'BLOCKER_RESOLVED',
    ]);
  });

  it('PM-03: assignment của blocker đã kết thúc thì chỉ A hiện hành resolve, bắt buộc resolutionNote; Manager khác 403', async () => {
    const { manager, boss, alice, r, taskId } = await setup({ started: true });
    const blockerId = await openBlocker(alice, taskId);
    await api(app, manager)
      .post(`/assignments/${r.alice.id}/manager-end`)
      .send({
        reason: 'Alice chuyển việc',
        expectedVersion: await assignmentVersion(r.alice.id),
      })
      .expect(200);

    await api(app, alice)
      .post(`/blockers/${blockerId}/resolve`)
      .send({})
      .expect(403);
    await api(app, boss)
      .post(`/blockers/${blockerId}/resolve`)
      .send({ resolutionNote: 'Đóng thay' })
      .expect(403);
    await api(app, manager)
      .post(`/blockers/${blockerId}/resolve`)
      .send({})
      .expect(400);
    expect((await task(manager, taskId)).availableActions).toContain(
      'RESOLVE_BLOCKER',
    );
    const res = await api(app, manager)
      .post(`/blockers/${blockerId}/resolve`)
      .send({ resolutionNote: 'Nguyên nhân không còn ảnh hưởng R mới' })
      .expect(200);
    expect(res.body.blocker).toMatchObject({
      status: 'RESOLVED',
      resolvedByUserId: manager.id,
    });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { objectId: blockerId, action: 'BLOCKER_RESOLVED' },
    });
    expect(audit.afterValue).toMatchObject({ accountableException: true });
    expect(audit.reason).toBe('Nguyên nhân không còn ảnh hưởng R mới');
  });

  it('block/unblock: Manager chuyển BLOCKED kèm reason; còn blocker OPEN thì unblock trả 422; resolve không tự unblock', async () => {
    const { manager, alice, taskId } = await setup({ started: true });
    const blockerId = await openBlocker(alice, taskId);
    let current = await task(manager, taskId);
    await api(app, alice)
      .post(`/tasks/${taskId}/block`)
      .send({ reason: 'Chờ', expectedVersion: current.version })
      .expect(403);
    await api(app, manager)
      .post(`/tasks/${taskId}/block`)
      .send({ reason: ' ', expectedVersion: current.version })
      .expect(400);
    const blocked = await api(app, manager)
      .post(`/tasks/${taskId}/block`)
      .send({ reason: 'Chờ khách hàng', expectedVersion: current.version })
      .expect(200);
    expect(blocked.body).toMatchObject({
      status: 'BLOCKED',
      currentInProgressSince: null,
    });

    // CWRM-52 #10493: Unblock bắt buộc reason không rỗng, kiểm trước guard blocker.
    for (const body of [{}, { reason: '   ' }]) {
      await api(app, manager)
        .post(`/tasks/${taskId}/unblock`)
        .send({ expectedVersion: blocked.body.version, ...body })
        .expect(400);
    }
    const stillOpen = await api(app, manager)
      .post(`/tasks/${taskId}/unblock`)
      .send({ expectedVersion: blocked.body.version, reason: 'Thử mở lại' })
      .expect(422);
    expect(stillOpen.body.error.code).toBe('OPEN_BLOCKERS_EXIST');

    await api(app, alice)
      .post(`/blockers/${blockerId}/resolve`)
      .send({})
      .expect(200);
    current = await task(manager, taskId);
    expect(current.status).toBe('BLOCKED');
    expect(current.availableActions).toContain('UNBLOCK');
    const unblocked = await api(app, manager)
      .post(`/tasks/${taskId}/unblock`)
      .send({ expectedVersion: current.version, reason: 'Khách đã phản hồi' })
      .expect(200);
    expect(unblocked.body.status).toBe('IN_PROGRESS');
    expect(unblocked.body.currentInProgressSince).not.toBeNull();
    const periods = await prisma.blockedPeriod.findMany({ where: { taskId } });
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({
      reason: 'Chờ khách hàng',
      endedByUserId: manager.id,
      endReason: 'Khách đã phản hồi',
    });
    expect(periods[0].endedAt).not.toBeNull();
  });

  it('comment: thành viên team và Manager trao đổi được, không reset R13, không đổi version; ngoài team 404', async () => {
    const { manager, carol, outsider, taskId } = await setup({ started: true });
    const before = await task(manager, taskId);
    const r13Before = await r13(taskId);
    await api(app, carol)
      .post(`/tasks/${taskId}/comments`)
      .send({ body: '  Mình hỗ trợ phần ảnh nhé  ' })
      .expect(201);
    await api(app, manager)
      .post(`/tasks/${taskId}/comments`)
      .send({ body: 'Ok' })
      .expect(201);
    await api(app, carol)
      .post(`/tasks/${taskId}/comments`)
      .send({ body: '   ' })
      .expect(400);
    await api(app, outsider)
      .post(`/tasks/${taskId}/comments`)
      .send({ body: 'Hi' })
      .expect(404);
    const list = await api(app, carol)
      .get(`/tasks/${taskId}/comments`)
      .expect(200);
    expect(list.body.items.map((c: { body: string }) => c.body)).toEqual([
      'Mình hỗ trợ phần ảnh nhé',
      'Ok',
    ]);
    expect((await task(manager, taskId)).version).toBe(before.version);
    expect(await r13(taskId)).toEqual(r13Before);
  });

  it('Work Update: R hoặc Manager ghi, reset R13; trùng bản gần nhất của cùng tác giả trả 422; người khác 403', async () => {
    const { manager, alice, carol, r, taskId } = await setup({ started: true });
    const created = await api(app, alice)
      .post(`/tasks/${taskId}/work-updates`)
      .send({ content: 'Xong dàn ý', outputUrl: 'https://docs.example.com/a' })
      .expect(201);
    expect(created.body).toMatchObject({
      assignmentId: r.alice.id,
      authorUserId: alice.id,
    });
    expect((await r13(taskId)).lastQualifyingActivityType).toBe('WORK_UPDATE');
    const dup = await api(app, alice)
      .post(`/tasks/${taskId}/work-updates`)
      .send({ content: 'Xong dàn ý' })
      .expect(422);
    expect(dup.body.error.code).toBe('WORK_UPDATE_DUPLICATE');
    const byManager = await api(app, manager)
      .post(`/tasks/${taskId}/work-updates`)
      .send({ content: 'Xong dàn ý' })
      .expect(201);
    expect(byManager.body.assignmentId).toBeNull();
    await api(app, carol)
      .post(`/tasks/${taskId}/work-updates`)
      .send({ content: 'Chen ngang' })
      .expect(403);
    await api(app, alice)
      .post(`/tasks/${taskId}/work-updates`)
      .send({ content: 'Thêm', outputUrl: 'ftp://x' })
      .expect(400);
    const list = await api(app, carol)
      .get(`/tasks/${taskId}/work-updates`)
      .expect(200);
    expect(list.body.total).toBe(2);
    // C52-RV03: mỗi Work Update có audit cùng transaction, giữ Task.version tại thời điểm ghi.
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { objectType: 'WORK_UPDATE', objectId: created.body.id },
    });
    expect(audit).toMatchObject({
      actorUserId: alice.id,
      action: 'WORK_UPDATE_CREATED',
      afterValue: {
        taskId,
        taskVersion: (await task(manager, taskId)).version,
        assignmentId: r.alice.id,
        activityType: 'WORK_UPDATE',
      },
    });
    expect(audit.createdAt.toISOString()).toBe(created.body.createdAt);
  });

  it('Work Update trùng gửi đồng thời: đúng một bản được lưu, một audit, R13 chỉ ghi một lần', async () => {
    const { alice, taskId } = await setup({ started: true });
    const send = () =>
      api(app, alice)
        .post(`/tasks/${taskId}/work-updates`)
        .send({ content: 'Đã gửi bản nháp' });
    const results = await Promise.all([send(), send(), send()]);
    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([
      201, 422, 422,
    ]);
    const saved = results.find((res) => res.status === 201)!.body;
    expect(await prisma.workUpdate.count({ where: { taskId } })).toBe(1);
    expect(
      await prisma.auditLog.count({ where: { objectType: 'WORK_UPDATE' } }),
    ).toBe(1);
    expect((await r13(taskId)).lastQualifyingActivityAt?.toISOString()).toBe(
      saved.createdAt,
    );
  });

  it('khoảng blocker liên tục (C52-RV01): blocker chồng lấn giữ đầu khoảng, hết blocker OPEN mới kết thúc', async () => {
    const { manager, alice, taskId } = await setup({ started: true });
    const open = async (cause: string) =>
      (
        await api(app, alice)
          .post(`/tasks/${taskId}/blockers`)
          .send({ cause, impact: 'Chậm tiến độ' })
          .expect(201)
      ).body.blocker as { id: string; openedAt: string };
    const resolve = (id: string) =>
      api(app, alice)
        .post(`/blockers/${id}/resolve`)
        .send({ resolutionNote: 'Đã xử lý' })
        .expect(200);
    const since = async () => (await task(manager, taskId)).openBlockerSince;

    const a = await open('Chờ số liệu');
    const b = await open('Chờ duyệt ảnh');
    await resolve(a.id);
    // A đã resolve nhưng B mở trước khi A đóng: khoảng vẫn bắt đầu từ A.
    expect(await since()).toBe(a.openedAt);
    await resolve(b.id);
    expect(await since()).toBeNull();
    const c = await open('Chờ khách');
    expect(await since()).toBe(c.openedAt);
  });

  it('dependency: khác team cùng workspace; chặn tự phụ thuộc, vòng, trùng, khác workspace, successor đã Start; Start chờ predecessor DONE', async () => {
    const { manager, carol, designTeamId, taskId } = await setup();
    const design = await newTask(manager, designTeamId, 'Thiết kế ảnh');
    const add = async (
      successor: string,
      predecessorTaskId: string,
      status: number,
    ) => {
      const { version } = await task(manager, successor);
      return api(app, manager)
        .post(`/tasks/${successor}/dependencies`)
        .send({ predecessorTaskId, expectedVersion: version })
        .expect(status);
    };

    expect((await add(taskId, taskId, 422)).body.error.code).toBe(
      'DEPENDENCY_CYCLE',
    );
    const edge = await add(taskId, design, 201);
    expect(edge.body).toMatchObject({
      predecessorTaskId: design,
      successorTaskId: taskId,
      dependencyType: 'FINISH_TO_START',
    });
    expect((await add(taskId, design, 409)).body.error.code).toBe(
      'UNIQUE_CONFLICT',
    );
    expect((await add(design, taskId, 422)).body.error.code).toBe(
      'DEPENDENCY_CYCLE',
    );

    const view = await task(carol, taskId);
    expect(view.predecessors).toEqual([
      expect.objectContaining({
        taskId: design,
        teamName: 'Design',
        status: 'TO_DO',
      }),
    ]);
    expect(view.availableActions).not.toContain('START');
    expect((await task(manager, design)).affectedTaskCount).toBe(1);
    expect((await start(manager, taskId, 422)).body.error.code).toBe(
      'PREDECESSOR_NOT_DONE',
    );

    const other = await user(app, 'other@example.com', 'Khác');
    const otherWs = await createWorkspace(app, other);
    const otherTeam = await createTeam(app, other, otherWs, 'Ngoài');
    await addToTeam(app, other, otherTeam, other);
    const foreign = await newTask(other, otherTeam, 'Task workspace khác');
    expect((await add(taskId, foreign, 422)).body.error.code).toBe(
      'CROSS_WORKSPACE_DEPENDENCY',
    );

    await api(app, manager)
      .post(`/dependencies/${edge.body.id}/remove`)
      .send({ reason: '' })
      .expect(400);
    await api(app, carol)
      .post(`/dependencies/${edge.body.id}/remove`)
      .send({ reason: 'Bỏ' })
      .expect(403);
    await api(app, manager)
      .post(`/dependencies/${edge.body.id}/remove`)
      .send({ reason: 'Ảnh có sẵn' })
      .expect(204);
    expect((await task(manager, design)).affectedTaskCount).toBe(0);
    await start(manager, taskId);
    expect((await add(taskId, design, 422)).body.error.code).toBe(
      'INVALID_STATE_TRANSITION',
    );
    expect(await auditActions(prisma, edge.body.id)).toEqual([
      'TASK_DEPENDENCY_ADDED',
      'TASK_DEPENDENCY_REMOVED',
    ]);
  });

  it('hai request thêm cạnh ngược chiều chạy đồng thời: đúng một cạnh được tạo, không có vòng', async () => {
    const { manager, teamId, taskId } = await setup();
    const other = await newTask(manager, teamId, 'Task B');
    for (let round = 0; round < 5; round++) {
      await prisma.taskDependency.deleteMany();
      const [va, vb] = [
        (await task(manager, taskId)).version,
        (await task(manager, other)).version,
      ];
      const results = await Promise.all([
        api(app, manager)
          .post(`/tasks/${taskId}/dependencies`)
          .send({ predecessorTaskId: other, expectedVersion: va }),
        api(app, manager)
          .post(`/tasks/${other}/dependencies`)
          .send({ predecessorTaskId: taskId, expectedVersion: vb }),
      ]);
      expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([
        201, 422,
      ]);
      expect(await prisma.taskDependency.count()).toBe(1);
    }
  });
});
