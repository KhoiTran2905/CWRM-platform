import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  RiskAiContext,
  type RiskAiCallerScope,
} from '../src/risk/risk-ai-context.js';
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

describe('WP-037 · Risk snapshot, currentness, redaction và Risk Context cho AI với PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let risk: RiskSnapshotService;
  let aiContext: RiskAiContext;

  beforeAll(async () => {
    app = await createIntegrationApp();
    prisma = app.get(PrismaService);
    risk = app.get(RiskSnapshotService);
    aiContext = app.get(RiskAiContext);
  });

  beforeEach(async () => {
    await clearPublicTables(prisma);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  /**
   * Team Content: manager (A), alice và bob là R Accepted của task hạn +48h; carol cùng team nhưng không là R;
   * outsider ở workspace nhưng ngoài team. Alice khai capacity 10h/tuần đã duyệt và còn 20h việc (R09 quá tải),
   * bob chưa nhập remaining effort (gap REMAINING_EFFORT_MISSING).
   */
  async function setup() {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const outsider = await user(app, 'out@example.com', 'Outsider');
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [alice, bob, carol, outsider])
      await joinWorkspace(app, manager, member, workspaceId);
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, alice, bob, carol])
      await addToTeam(app, manager, teamId, member);
    const taskId = (
      await api(app, manager)
        .post('/tasks')
        .send({
          teamId,
          title: 'Viết bài',
          accountableUserId: manager.id,
          priority: 'MEDIUM',
          deadlineAt: new Date(Date.now() + 48 * HOUR).toISOString(),
          deadlineType: 'FLEXIBLE',
          requiredPeople: 2,
          assignmentMode: 'DIRECT',
        })
        .expect(201)
    ).body.id as string;
    const offers = (
      await api(app, manager)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({ userIds: [alice.id, bob.id], expectedVersion: 1 })
        .expect(201)
    ).body as { id: string; userId: string }[];
    for (const who of [alice, bob]) {
      const offer = offers.find((o) => o.userId === who.id)!;
      await api(app, who)
        .post(`/assignments/${offer.id}/respond`)
        .send({ response: 'ACCEPTED', expectedVersion: 1 })
        .expect(200);
    }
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
    await prisma.assignment.updateMany({
      where: { taskId, userId: alice.id },
      data: { remainingEffortHours: 20 },
    });
    return {
      manager,
      alice,
      bob,
      carol,
      outsider,
      workspaceId,
      teamId,
      taskId,
    };
  }

  const current = (caller: TestUser, taskId: string) =>
    api(app, caller).get(`/tasks/${taskId}/risk-snapshots/current`).expect(200);

  async function taskVersion(taskId: string) {
    return (await prisma.task.findUniqueOrThrow({ where: { id: taskId } }))
      .version;
  }

  it('EVENT: lưu snapshot khi fingerprint đổi, không lưu lại khi dữ liệu giữ nguyên; currentness theo dữ liệu hiện tại', async () => {
    const { manager, taskId } = await setup();
    const before = await current(manager, taskId);
    expect(before.body).toEqual({ isCurrent: false, evaluationError: null });

    await risk.pollEvents();
    await risk.pollEvents();
    const first = await current(manager, taskId);
    expect(first.body).toMatchObject({
      isCurrent: true,
      evaluationError: null,
      snapshot: {
        taskId,
        triggerSource: 'EVENT',
        ruleVersion: '2.0.0',
        evaluationCoverage: 'PARTIAL',
        riskLevel: 'HIGH',
      },
    });
    expect(first.body.snapshot.triggeredRules).toContain('R09');
    expect(first.body.snapshot.inputFingerprint).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );
    expect(await prisma.riskSnapshot.count()).toBe(1);

    // Đổi dữ liệu đầu vào (priority) mà chưa đánh giá lại: snapshot cũ không còn current.
    await api(app, manager)
      .patch(`/tasks/${taskId}`)
      .send({
        priority: 'LOW',
        expectedVersion: await taskVersion(taskId),
      })
      .expect(200);
    expect((await current(manager, taskId)).body.isCurrent).toBe(false);

    await risk.pollEvents();
    const second = await current(manager, taskId);
    expect(second.body.isCurrent).toBe(true);
    expect(second.body.snapshot.id).not.toBe(first.body.snapshot.id);
    const history = await api(app, manager)
      .get(`/tasks/${taskId}/risk-snapshots?page=1&pageSize=10`)
      .expect(200);
    expect(history.body.total).toBe(2);
    expect(history.body.items.map((s: { id: string }) => s.id)).toEqual([
      second.body.snapshot.id,
      first.body.snapshot.id,
    ]);
    // Snapshot cũ bất biến.
    expect(history.body.items[1].inputFingerprint).toBe(
      first.body.snapshot.inputFingerprint,
    );
  });

  it('R09: Manager thấy đủ; Member chỉ thấy workload của mình, phần R khác chỉ còn số tổng hợp; groupId opaque', async () => {
    const { manager, alice, bob, taskId } = await setup();
    await risk.pollEvents();

    const full = (await current(manager, taskId)).body.snapshot;
    const fields = (s: {
      evidence: { ruleId?: string; field: string; value: unknown }[];
    }) => s.evidence.filter((e) => e.ruleId === 'R09').map((e) => e.field);
    expect(fields(full)).toEqual(
      expect.arrayContaining([
        'subjectUserId',
        'approvedWeeklyHours',
        'availableHours',
        'cumulativeRemainingHours',
        'workloadRatioPercent',
      ]),
    );
    const groupIds = new Set(
      full.evidence
        .filter((e: { groupId: string | null }) => e.groupId)
        .map((e: { groupId: string }) => e.groupId),
    );
    expect(groupIds.size).toBe(1);
    for (const id of groupIds) expect(id).toMatch(/^g[0-9a-f]{16}$/);
    expect(full.notEvaluated).toEqual([
      expect.objectContaining({
        ruleId: 'R09',
        subjectUserId: bob.id,
        reasonCode: 'CAPACITY_NOT_DECLARED',
      }),
      expect.objectContaining({
        ruleId: 'R09',
        subjectUserId: bob.id,
        reasonCode: 'REMAINING_EFFORT_MISSING',
      }),
    ]);
    expect(
      full.evidence.find(
        (e: { field: string }) => e.field === 'workloadRatioPercent',
      ).unit,
    ).toBe('percent');

    const own = (await current(alice, taskId)).body.snapshot;
    expect(fields(own)).toEqual(fields(full));
    expect(
      own.notEvaluated.map(
        (g: { subjectUserId: string | null }) => g.subjectUserId,
      ),
    ).toEqual([null, null]);

    const other = (await current(bob, taskId)).body.snapshot;
    expect(fields(other)).not.toContain('subjectUserId');
    expect(fields(other)).not.toContain('approvedWeeklyHours');
    expect(fields(other)).not.toContain('availableHours');
    expect(fields(other)).not.toContain('cumulativeRemainingHours');
    expect(fields(other)).toContain('workloadRatioPercent');
    expect(JSON.stringify(other)).not.toContain(alice.id);
    expect(
      other.notEvaluated.map(
        (g: { subjectUserId: string | null }) => g.subjectUserId,
      ),
    ).toEqual([bob.id, bob.id]);
    expect(other.riskLevel).toBe(full.riskLevel);
  });

  it('HOURLY: ghi snapshot khi kết quả đổi do thời gian trôi (R13 sau 72h), không ghi trùng', async () => {
    const { manager, taskId } = await setup();
    await prisma.task.update({
      where: { id: taskId },
      data: {
        status: 'IN_PROGRESS',
        currentInProgressSince: new Date(),
        deadlineAt: new Date(Date.now() + 30 * 24 * HOUR),
      },
    });
    await risk.pollEvents();
    expect(
      (await current(manager, taskId)).body.snapshot.triggeredRules,
    ).not.toContain('R13');
    const later = new Date(Date.now() + 73 * HOUR);
    await risk.pollEvents(later);
    expect(await prisma.riskSnapshot.count()).toBe(1);
    await risk.runHourly(later);
    await risk.runHourly(later);
    const rows = await prisma.riskSnapshot.findMany({
      orderBy: { evaluatedAt: 'asc' },
    });
    expect(rows.map((r) => r.triggerSource)).toEqual(['EVENT', 'HOURLY']);
    expect(rows[1].triggeredRules).toContain('R13');
    expect(rows[1].evaluatedAt.toISOString()).toBe(later.toISOString());
  });

  it('MANUAL chỉ Manager; lỗi toàn engine không tạo snapshot LOW giả và trả evaluationError', async () => {
    const { manager, alice, taskId } = await setup();
    await api(app, alice).post(`/tasks/${taskId}/risk-snapshots`).expect(403);
    const manual = await api(app, manager)
      .post(`/tasks/${taskId}/risk-snapshots`)
      .expect(200);
    expect(manual.body).toMatchObject({
      status: 'SUCCESS',
      isCurrent: true,
      snapshot: { triggerSource: 'MANUAL', taskId },
    });

    vi.spyOn(risk, 'engine').mockImplementation(() => {
      throw new Error('engine down');
    });
    await api(app, manager)
      .patch(`/tasks/${taskId}`)
      .send({ priority: 'HIGH', expectedVersion: await taskVersion(taskId) })
      .expect(200);
    await risk.pollEvents();
    await risk.runHourly();
    expect(await prisma.riskSnapshot.count()).toBe(1);
    const failed = await current(manager, taskId);
    expect(failed.body).toMatchObject({
      isCurrent: false,
      evaluationError: 'RISK_EVALUATION_FAILED',
      snapshot: { id: manual.body.snapshot.id },
    });
    const unavailable = await api(app, manager)
      .post(`/tasks/${taskId}/risk-snapshots`)
      .expect(503);
    expect(unavailable.body.error.code).toBe('RISK_EVALUATION_FAILED');
    expect(await prisma.riskSnapshot.count()).toBe(1);
  });

  it('C53-RV02: sau lần đánh giá lỗi, snapshot cũ không hiện hành dù đọc lại chạy được; đánh giá lại thành công thì phục hồi', async () => {
    const { manager, taskId } = await setup();
    await risk.pollEvents();
    const before = (await current(manager, taskId)).body;
    expect(before.isCurrent).toBe(true);
    const rows = await prisma.riskSnapshot.count();

    const expectStale = async () => {
      vi.restoreAllMocks();
      const stale = (await current(manager, taskId)).body;
      expect(stale).toMatchObject({
        isCurrent: false,
        evaluationError: 'RISK_EVALUATION_FAILED',
        snapshot: { id: before.snapshot.id },
      });
      expect(JSON.stringify(stale)).not.toContain('bi-mat-noi-bo');
      const task = await api(app, manager).get(`/tasks/${taskId}`).expect(200);
      expect(task.body.risk).toMatchObject({
        snapshotId: before.snapshot.id,
        isCurrent: false,
      });
      expect(await prisma.riskSnapshot.count()).toBe(rows);
    };
    const expectRecovered = async () => {
      await risk.pollEvents();
      expect((await current(manager, taskId)).body).toMatchObject({
        isCurrent: true,
        evaluationError: null,
      });
    };
    const boom = () => {
      throw new Error('bi-mat-noi-bo');
    };

    // Engine lỗi.
    vi.spyOn(risk, 'engine').mockImplementation(boom);
    await risk.runHourly();
    await expectStale();
    await expectRecovered();
    // Tải dữ liệu đầu vào lỗi.
    vi.spyOn(risk, 'load').mockImplementation(boom);
    await risk.pollEvents();
    await expectStale();
    await expectRecovered();
    // Transaction lỗi.
    vi.spyOn(prisma, '$transaction').mockRejectedValue(
      new Error('bi-mat-noi-bo'),
    );
    await risk.pollEvents();
    await expectStale();
    await expectRecovered();
    // Mất database khi đọc danh sách workspace: không ném lỗi ra timer.
    vi.spyOn(prisma.workspace, 'findMany').mockRejectedValue(
      new Error('bi-mat-noi-bo'),
    );
    await expect(risk.pollEvents()).resolves.toBeUndefined();
    await expectStale();
    await expectRecovered();

    // MANUAL lỗi cũng làm snapshot cũ mất hiện hành; MANUAL thành công thì phục hồi.
    vi.spyOn(risk, 'engine').mockImplementation(boom);
    await api(app, manager).post(`/tasks/${taskId}/risk-snapshots`).expect(503);
    await expectStale();
    await api(app, manager).post(`/tasks/${taskId}/risk-snapshots`).expect(200);
    expect((await current(manager, taskId)).body).toMatchObject({
      isCurrent: true,
      evaluationError: null,
    });

    // Lỗi tải dữ liệu đúng lúc đọc: vẫn trả snapshot gần nhất, không hiện hành, không 500.
    vi.spyOn(risk, 'load').mockImplementation(boom);
    expect((await current(manager, taskId)).body).toMatchObject({
      isCurrent: false,
      evaluationError: 'RISK_EVALUATION_FAILED',
      snapshot: { taskId },
    });
  });

  it('C53-RV02: lượt HOURLY lỗi thì lượt EVENT phục hồi kế tiếp bù kết quả đổi theo giờ', async () => {
    const { manager, taskId } = await setup();
    await prisma.task.update({
      where: { id: taskId },
      data: {
        status: 'IN_PROGRESS',
        currentInProgressSince: new Date(),
        deadlineAt: new Date(Date.now() + 30 * 24 * HOUR),
      },
    });
    await risk.pollEvents();
    const later = new Date(Date.now() + 73 * HOUR);
    vi.spyOn(risk, 'engine').mockImplementation(() => {
      throw new Error('engine down');
    });
    await risk.runHourly(later);
    vi.restoreAllMocks();
    await risk.pollEvents(later);
    expect(
      (await current(manager, taskId)).body.snapshot.triggeredRules,
    ).toContain('R13');
  });

  it('Risk Context cho AI: chỉ snapshot hiện hành, evidence đã lọc theo người gọi, khóa visibility theo quyền hiện tại', async () => {
    const { manager, alice, bob, outsider, workspaceId, teamId, taskId } =
      await setup();
    const scope = (who: TestUser, role: 'MANAGER' | 'MEMBER') =>
      ({
        workspaceId,
        teamId,
        taskId,
        userId: who.id,
        role,
        taskVersion: 1,
      }) satisfies RiskAiCallerScope;
    const read = (s: RiskAiCallerScope) =>
      prisma.$transaction((tx) => aiContext.readCurrent(tx, s));
    const keys = (s: RiskAiCallerScope, list: string[]) =>
      prisma.$transaction((tx) => aiContext.readVisibleKeys(tx, s, list));

    // Chưa có snapshot: context vẫn hợp lệ với dữ kiện task, snapshot null.
    const empty = await read(scope(bob, 'MEMBER'));
    expect(empty).toMatchObject({ snapshotId: null, riskLevel: null });
    expect(empty!.evidence.map((e) => e.field)).toEqual([
      'status',
      'progress',
      'deadlineAt',
      'priority',
      'deadlineType',
    ]);

    await risk.pollEvents();
    const forBob = (await read(scope(bob, 'MEMBER')))!;
    const snapshot = (await current(manager, taskId)).body.snapshot;
    expect(forBob.snapshotId).toBe(snapshot.id);
    expect(forBob.riskLevel).toBe(snapshot.riskLevel);
    expect(JSON.stringify(forBob)).not.toContain(alice.id);
    const forManager = (await read(scope(manager, 'MANAGER')))!;
    const aliceKey = forManager.evidence.find(
      (e) => e.field === 'subjectUserId',
    )!.visibilityKey;
    expect(aliceKey).toBe(`v1:workload:${taskId}:${alice.id}`);
    const bobKeys = [...new Set(forBob.evidence.map((e) => e.visibilityKey))];
    expect(bobKeys).toEqual([
      `v1:task:${taskId}`,
      `v1:workload-aggregate:${taskId}`,
    ]);

    // Khóa lịch sử: Manager thấy workload của alice, bob thì không; khóa lạ hoặc task khác không được cấp.
    const all = [
      ...bobKeys,
      aliceKey,
      `v1:task:${workspaceId}`,
      'task:metadata',
    ];
    expect(await keys(scope(manager, 'MANAGER'), all)).toEqual([
      ...bobKeys,
      aliceKey,
    ]);
    expect(await keys(scope(bob, 'MEMBER'), all)).toEqual(bobKeys);
    expect(await keys(scope(alice, 'MEMBER'), all)).toEqual([
      ...bobKeys,
      aliceKey,
    ]);
    // Workload không xác định được người (C46-P3B-R02): chỉ Manager được cấp khóa.
    const unscoped = [`v1:workload-unscoped:${taskId}`];
    expect(await keys(scope(manager, 'MANAGER'), unscoped)).toEqual(unscoped);
    expect(await keys(scope(alice, 'MEMBER'), unscoped)).toEqual([]);

    // Ngoài team hoặc scope lệch workspace: không có context, không cấp khóa.
    expect(await read(scope(outsider, 'MEMBER'))).toBeNull();
    expect(await keys(scope(outsider, 'MEMBER'), all)).toEqual([]);
    expect(
      await read({ ...scope(manager, 'MANAGER'), workspaceId: teamId }),
    ).toBeNull();

    // Mất quyền team: quyền hiện tại được đánh giá lại, kể cả với khóa đã từng cấp.
    await prisma.teamMembership.updateMany({
      where: { teamId, userId: bob.id },
      data: { status: 'INACTIVE' },
    });
    expect(await keys(scope(bob, 'MEMBER'), all)).toEqual([]);
    expect(await read(scope(bob, 'MEMBER'))).toBeNull();

    // Dữ liệu đổi sau snapshot: không trình bày risk cũ như hiện hành.
    await api(app, manager)
      .patch(`/tasks/${taskId}`)
      .send({ priority: 'HIGH', expectedVersion: await taskVersion(taskId) })
      .expect(200);
    expect(await read(scope(alice, 'MEMBER'))).toMatchObject({
      snapshotId: null,
      riskLevel: null,
    });
  });

  it('GET /risk-rules: AUTHENTICATED, không cần thuộc workspace nào; đủ R01–R13 và cùng ruleVersion với engine', async () => {
    await api(app).get('/risk-rules').expect(401);
    const newcomer = await user(app, 'new@example.com', 'Người mới');
    const { body } = await api(app, newcomer).get('/risk-rules').expect(200);

    type Rule = {
      ruleId: string;
      boostable: boolean;
      baseLevel: string;
      ruleVersion: string;
    };
    const rules = body.rules as Rule[];
    expect(rules.map((r) => r.ruleId)).toEqual(
      Array.from(
        { length: 13 },
        (_, i) => `R${String(i + 1).padStart(2, '0')}`,
      ),
    );
    expect(rules.filter((r) => r.boostable).map((r) => r.ruleId)).toEqual([
      'R03',
      'R05',
      'R07',
      'R08',
      'R10',
      'R12',
    ]);
    expect(
      rules.filter((r) => r.baseLevel === 'HIGH').map((r) => r.ruleId),
    ).toEqual(['R01', 'R02', 'R04', 'R06', 'R11']);
    expect(Object.keys(rules[0]).sort()).toEqual([
      'baseLevel',
      'boostable',
      'condition',
      'name',
      'ruleId',
      'ruleVersion',
    ]);

    // Snapshot thật do engine tạo mang cùng ruleVersion với danh mục.
    const { manager, taskId } = await setup();
    const evaluated = await api(app, manager)
      .post(`/tasks/${taskId}/risk-snapshots`)
      .expect(200);
    expect(body.ruleVersion).toBe(evaluated.body.snapshot.ruleVersion);
    expect(new Set(rules.map((r) => r.ruleVersion))).toEqual(
      new Set([body.ruleVersion]),
    );
  });
});
