import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RiskSnapshotService } from '../src/risk/risk-snapshot.service.js';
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

const HOUR = 3_600_000;

describe('C53-RV03 · Task.risk, bộ lọc riskLevel và dashboard dùng dữ liệu risk thật', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let risk: RiskSnapshotService;

  beforeAll(async () => {
    app = await createIntegrationApp();
    prisma = app.get(PrismaService);
    risk = app.get(RiskSnapshotService);
  });

  beforeEach(async () => {
    await clearPublicTables(prisma);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  /**
   * Team Content: alice là R của "Gấp" (hạn +36h, HIGH) và "Xa" (hạn +30 ngày). Team Design: bob là R của
   * "Thiết kế". alice có capacity 10h/tuần, còn 20h việc ở "Gấp" nên quá tải; bob chưa khai capacity.
   */
  async function setup() {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [alice, bob])
      await joinWorkspace(app, manager, member, workspaceId);
    const content = await createTeam(app, manager, workspaceId, 'Content');
    const design = await createTeam(app, manager, workspaceId, 'Design');
    for (const member of [manager, alice])
      await addToTeam(app, manager, content, member);
    for (const member of [manager, bob])
      await addToTeam(app, manager, design, member);
    const urgent = await newTask(manager, content, 'Gấp', 36, 'HIGH', alice);
    const later = await newTask(manager, content, 'Xa', 720, 'LOW', alice);
    const other = await newTask(manager, design, 'Thiết kế', 720, 'LOW', bob);
    const now = new Date();
    await prisma.memberCapacity.create({
      data: {
        workspaceId,
        userId: alice.id,
        declaredWeeklyHours: 10,
        declaredAt: now,
        approvedWeeklyHours: 10,
        approvedByUserId: manager.id,
        approvedAt: now,
        status: 'APPROVED',
      },
    });
    for (const [taskId, hours] of [
      [urgent, 20],
      [later, 1],
    ] as const)
      await prisma.assignment.updateMany({
        where: { taskId },
        data: { remainingEffortHours: hours },
      });
    return { manager, alice, bob, workspaceId, content, urgent, later, other };
  }

  async function newTask(
    manager: TestUser,
    teamId: string,
    title: string,
    hours: number,
    priority: string,
    responsible: TestUser,
  ) {
    const id = (
      await api(app, manager)
        .post('/tasks')
        .send({
          teamId,
          title,
          accountableUserId: manager.id,
          priority,
          deadlineAt: new Date(Date.now() + hours * HOUR).toISOString(),
          deadlineType: 'FLEXIBLE',
          requiredPeople: 1,
          assignmentMode: 'DIRECT',
        })
        .expect(201)
    ).body.id as string;
    const [offer] = (
      await api(app, manager)
        .post(`/tasks/${id}/direct-assignments`)
        .send({ userIds: [responsible.id], expectedVersion: 1 })
        .expect(201)
    ).body as { id: string }[];
    await api(app, responsible)
      .post(`/assignments/${offer!.id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(200);
    return id;
  }

  const get = async (who: TestUser, path: string) =>
    (await api(app, who).get(path).expect(200)).body;
  const ids = (page: { items: { id: string }[] }) =>
    page.items.map((t) => t.id);

  it('Task.risk: null khi chưa có snapshot, là snapshot mới nhất sau đánh giá, null khi DONE; mutation trả isCurrent=false cho tới khi đánh giá lại', async () => {
    const { manager, urgent } = await setup();
    expect((await get(manager, `/tasks/${urgent}`)).risk).toBeNull();
    await risk.pollEvents();
    const snapshot = await prisma.riskSnapshot.findFirstOrThrow({
      where: { taskId: urgent },
    });
    const task = await get(manager, `/tasks/${urgent}`);
    expect(task.risk).toEqual({
      snapshotId: snapshot.id,
      riskLevel: 'HIGH',
      evaluatedAt: snapshot.evaluatedAt.toISOString(),
      ruleVersion: '2.0.0',
      isCurrent: true,
      evaluationCoverage: 'COMPLETE',
      notEvaluatedCount: 0,
      triggeredRules: snapshot.triggeredRules,
    });
    const patched = await api(app, manager)
      .patch(`/tasks/${urgent}`)
      .send({ priority: 'LOW', expectedVersion: task.version })
      .expect(200);
    expect(patched.body.risk).toMatchObject({
      snapshotId: snapshot.id,
      isCurrent: false,
    });
    await risk.pollEvents();
    expect((await get(manager, `/tasks/${urgent}`)).risk.isCurrent).toBe(true);

    await prisma.task.update({
      where: { id: urgent },
      data: { status: 'DONE', progress: 100, completedAt: new Date() },
    });
    expect((await get(manager, `/tasks/${urgent}`)).risk).toBeNull();
  });

  it('GET /tasks?riskLevel lọc trên dữ liệu thật, ghép được với bộ lọc khác và giữ ACL', async () => {
    const { manager, alice, bob, workspaceId, urgent, later, other } =
      await setup();
    const base = `/tasks?workspaceId=${workspaceId}`;
    expect((await get(manager, `${base}&riskLevel=LOW`)).total).toBe(0);
    await risk.pollEvents();
    expect(ids(await get(manager, `${base}&riskLevel=HIGH`))).toEqual([urgent]);
    expect(ids(await get(manager, `${base}&riskLevel=LOW`)).sort()).toEqual(
      [later, other].sort(),
    );
    expect(ids(await get(alice, `${base}&riskLevel=LOW`))).toEqual([later]);
    expect(ids(await get(bob, `${base}&riskLevel=HIGH`))).toEqual([]);
    expect(
      ids(
        await get(
          manager,
          `${base}&riskLevel=LOW&responsibleUserId=${bob.id}&openWorkState=NOT_OPENED`,
        ),
      ),
    ).toEqual([other]);
  });

  it('PREDECESSOR_AT_RISK chỉ khi predecessor trực tiếp có snapshot hiện hành MEDIUM/HIGH', async () => {
    const { manager, urgent, later } = await setup();
    const { version } = await get(manager, `/tasks/${later}`);
    await api(app, manager)
      .post(`/tasks/${later}/dependencies`)
      .send({ predecessorTaskId: urgent, expectedVersion: version })
      .expect(201);
    const warning = async () =>
      (await get(manager, `/tasks/${later}`)).predecessors[0].dependencyWarning;
    expect(await warning()).toBeNull();
    await risk.pollEvents();
    expect(await warning()).toBe('PREDECESSOR_AT_RISK');
    // Snapshot cũ không được dùng để cảnh báo.
    await prisma.task.update({
      where: { id: urgent },
      data: { priority: 'LOW' },
    });
    expect(await warning()).toBeNull();
  });

  it('dashboard Manager: số đếm, người quá tải và bộ lọc theo dữ liệu thật; Member nhận 403', async () => {
    const { manager, alice, workspaceId, content, urgent, other } =
      await setup();
    const path = `/dashboard/manager?workspaceId=${workspaceId}`;
    await api(app, alice).get(path).expect(403);
    // Chưa đánh giá: không có mức nào, và báo rõ 3 task chưa có risk hiện hành.
    expect(await get(manager, path)).toMatchObject({
      countsByRiskLevel: { LOW: 0, MEDIUM: 0, HIGH: 0 },
      riskNotCurrentTaskCount: 3,
      total: 3,
    });

    await risk.pollEvents();
    await api(app, manager)
      .patch(`/tasks/${other}`)
      .send({
        title: 'Thiết kế lại',
        expectedVersion: (await get(manager, `/tasks/${other}`)).version,
      })
      .expect(200);
    const board = await get(manager, path);
    expect(board).toMatchObject({
      countsByStatus: {
        TO_DO: 3,
        IN_PROGRESS: 0,
        BLOCKED: 0,
        REVIEW: 0,
        DONE: 0,
      },
      countsByRiskLevel: { LOW: 2, MEDIUM: 0, HIGH: 1 },
      riskNotCurrentTaskCount: 0,
      partialCoverageTaskCount: 1,
      milestoneReadyCount: 0,
      pendingWithdrawalRequestCount: 0,
      pendingCapacityApprovalCount: 0,
      pendingOpenWorkRequestCount: 0,
      awaitingReviewCount: 0,
      page: 1,
      pageSize: 20,
      total: 3,
    });
    expect(board.tasks[0].risk.isCurrent).toBe(true);
    expect(board.overloadedMembers).toEqual([
      {
        subjectUserId: alice.id,
        displayName: 'Alice',
        horizonAt: (await get(manager, `/tasks/${urgent}`)).deadlineAt,
        workloadRatioPercent: expect.any(Number),
        affectedTaskCount: 1,
      },
    ]);
    expect(board.overloadedMembers[0].workloadRatioPercent).toBeGreaterThan(
      125,
    );

    const filtered = await get(
      manager,
      `${path}&teamId=${content}&riskLevel=LOW`,
    );
    expect(filtered).toMatchObject({
      countsByRiskLevel: { LOW: 1, MEDIUM: 0, HIGH: 0 },
      partialCoverageTaskCount: 0,
      overloadedMembers: [],
      total: 1,
    });

    // Engine lỗi: giữ số liệu snapshot gần nhất nhưng báo không task nào hiện hành.
    vi.spyOn(risk, 'engine').mockImplementation(() => {
      throw new Error('engine down');
    });
    await risk.pollEvents();
    expect(await get(manager, path)).toMatchObject({
      countsByRiskLevel: { LOW: 2, MEDIUM: 0, HIGH: 1 },
      riskNotCurrentTaskCount: 3,
    });
  });

  it('dashboard Manager đếm các việc chờ xử lý', async () => {
    const { manager, alice, bob, workspaceId, urgent, later, other } =
      await setup();
    const now = new Date();
    await prisma.memberCapacity.create({
      data: {
        workspaceId,
        userId: bob.id,
        declaredWeeklyHours: 20,
        declaredAt: now,
        status: 'PENDING_APPROVAL',
      },
    });
    const assignment = await prisma.assignment.findFirstOrThrow({
      where: { taskId: urgent, userId: alice.id },
    });
    await api(app, alice)
      .post(`/assignments/${assignment.id}/withdrawal-requests`)
      .send({ reason: 'Bận', expectedVersion: assignment.version })
      .expect(201);
    await prisma.task.update({
      where: { id: later },
      data: {
        status: 'REVIEW',
        startedAt: now,
        currentReviewSince: now,
        progress: 100,
      },
    });
    const milestone = await prisma.milestone.create({
      data: {
        teamId: (await prisma.task.findUniqueOrThrow({ where: { id: other } }))
          .teamId,
        name: 'Ra mắt',
        deadlineAt: new Date(Date.now() + 40 * 24 * HOUR),
      },
    });
    await prisma.task.update({
      where: { id: other },
      data: {
        milestoneId: milestone.id,
        status: 'DONE',
        progress: 100,
        completedAt: now,
      },
    });
    expect(
      await get(manager, `/dashboard/manager?workspaceId=${workspaceId}`),
    ).toMatchObject({
      countsByStatus: { TO_DO: 1, REVIEW: 1, DONE: 1 },
      milestoneReadyCount: 1,
      pendingWithdrawalRequestCount: 1,
      pendingCapacityApprovalCount: 1,
      awaitingReviewCount: 1,
    });
  });

  it('My Work: từng section của riêng người gọi, workload chỉ của chính mình, phân trang độc lập', async () => {
    const { manager, alice, bob, workspaceId, content, urgent, later, other } =
      await setup();
    const invited = (
      await api(app, manager)
        .post('/tasks')
        .send({
          teamId: content,
          title: 'Chờ nhận',
          accountableUserId: manager.id,
          priority: 'LOW',
          deadlineAt: new Date(Date.now() + 900 * HOUR).toISOString(),
          deadlineType: 'FLEXIBLE',
          requiredPeople: 1,
          assignmentMode: 'DIRECT',
        })
        .expect(201)
    ).body.id as string;
    await api(app, manager)
      .post(`/tasks/${invited}/direct-assignments`)
      .send({ userIds: [alice.id], expectedVersion: 1 })
      .expect(201);
    await prisma.task.update({
      where: { id: urgent },
      data: {
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        currentInProgressSince: new Date(),
      },
    });
    await risk.pollEvents();
    const path = `/dashboard/my-work?workspaceId=${workspaceId}`;
    const mine = await get(alice, path);
    expect(ids(mine.myTasks)).toEqual([urgent, later]);
    expect(mine.myTasks.items[0].risk).toMatchObject({
      riskLevel: 'HIGH',
      isCurrent: true,
    });
    expect(
      mine.pendingDirectAssignments.items.map(
        (a: { taskId: string }) => a.taskId,
      ),
    ).toEqual([invited]);
    expect(mine.myOpenWorkRequests.items).toEqual([]);
    expect(
      mine.tasksAwaitingMyConfirmation.map((t: { id: string }) => t.id),
    ).toEqual([urgent]);
    expect(mine.counts).toEqual({
      myTasks: 2,
      pendingDirectAssignments: 1,
      myOpenWorkRequests: 0,
      tasksAwaitingMyConfirmation: 1,
    });
    expect(mine.myWorkload.capacity).toMatchObject({
      userId: alice.id,
      approvedWeeklyHours: 10,
      status: 'APPROVED',
    });
    expect(mine.myWorkload.r09Horizons).toHaveLength(2);
    expect(mine.myWorkload.r09Horizons[0]).toEqual({
      horizonAt: mine.myTasks.items[0].deadlineAt,
      approvedWeeklyHours: 10,
      availableHours: expect.any(Number),
      cumulativeRemainingHours: 20,
      workloadRatioPercent: expect.any(Number),
    });
    expect(mine.myWorkload.r09Horizons[1].cumulativeRemainingHours).toBe(21);

    // Bob chưa khai capacity: mốc có mặt với giá trị null, không thay bằng 0.
    const bobs = await get(bob, path);
    expect(ids(bobs.myTasks)).toEqual([other]);
    expect(bobs.myWorkload.capacity.status).toBe('NOT_DECLARED');
    expect(bobs.myWorkload.r09Horizons).toEqual([
      {
        horizonAt: bobs.myTasks.items[0].deadlineAt,
        approvedWeeklyHours: null,
        availableHours: null,
        cumulativeRemainingHours: null,
        workloadRatioPercent: null,
      },
    ]);
    expect(JSON.stringify(bobs)).not.toContain(alice.id);

    const second = await get(alice, `${path}&myTasksPage=2&myTasksPageSize=1`);
    expect(ids(second.myTasks)).toEqual([later]);
    expect(second.myTasks).toMatchObject({ page: 2, pageSize: 1, total: 2 });
    expect(second.pendingDirectAssignments.page).toBe(1);
    await api(app, alice).get(`${path}&myTasksPageSize=101`).expect(400);
    const outsider = await user(app, 'out@example.com', 'Ngoài');
    await api(app, outsider).get(path).expect(404);
  });
});
