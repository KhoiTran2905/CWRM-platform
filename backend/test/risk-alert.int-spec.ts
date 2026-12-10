import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { Prisma } from '../src/generated/prisma/client.js';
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

interface AlertItem {
  id: string;
  taskId: string | null;
  taskTitle: string | null;
  milestoneId: string | null;
  milestoneName: string | null;
  type: string;
  groupKey: string;
  ruleId: string | null;
  currentSnapshotId: string | null;
  riskLevel: string | null;
  status: string;
  resolvedAt: string | null;
  unread: boolean;
}

describe('WP-037 · Alert RISK, EARLY_DEPENDENCY, MILESTONE_CONFIRMATION và API /alerts với PostgreSQL', () => {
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
  });

  afterAll(async () => {
    await app.close();
  });

  /**
   * Team Content: manager (A), alice là R Accepted của task "Viết bài" hạn +36h, progress 0 (R03 MEDIUM, boost HIGH vì
   * priority HIGH); carol cùng team nhưng không là A/R; outsider ở workspace nhưng ngoài team.
   */
  async function setup() {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const outsider = await user(app, 'out@example.com', 'Outsider');
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [alice, carol, outsider])
      await joinWorkspace(app, manager, member, workspaceId);
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, alice, carol])
      await addToTeam(app, manager, teamId, member);
    const taskId = await newTask(manager, teamId, 'Viết bài', 36);
    const [offer] = (
      await api(app, manager)
        .post(`/tasks/${taskId}/direct-assignments`)
        .send({ userIds: [alice.id], expectedVersion: 1 })
        .expect(201)
    ).body as { id: string }[];
    await api(app, alice)
      .post(`/assignments/${offer.id}/respond`)
      .send({ response: 'ACCEPTED', expectedVersion: 1 })
      .expect(200);
    return { manager, alice, carol, outsider, workspaceId, teamId, taskId };
  }

  async function newTask(
    manager: TestUser,
    teamId: string,
    title: string,
    hoursToDeadline: number,
  ) {
    return (
      await api(app, manager)
        .post('/tasks')
        .send({
          teamId,
          title,
          accountableUserId: manager.id,
          priority: 'HIGH',
          deadlineAt: new Date(
            Date.now() + hoursToDeadline * HOUR,
          ).toISOString(),
          deadlineType: 'FLEXIBLE',
          requiredPeople: 1,
          assignmentMode: 'DIRECT',
        })
        .expect(201)
    ).body.id as string;
  }

  async function alerts(caller: TestUser, query = '') {
    const res = await api(app, caller).get(`/alerts${query}`).expect(200);
    return res.body as { items: AlertItem[]; total: number };
  }

  async function moveDeadline(
    manager: TestUser,
    taskId: string,
    hours: number,
  ) {
    const { version } = await prisma.task.findUniqueOrThrow({
      where: { id: taskId },
    });
    await api(app, manager)
      .patch(`/tasks/${taskId}`)
      .send({
        deadlineAt: new Date(Date.now() + hours * HOUR).toISOString(),
        expectedVersion: version,
      })
      .expect(200);
  }

  it('RISK: mở theo rule kích hoạt cho A và R, người khác không thấy; đọc riêng từng người; hết nguyên nhân thì RESOLVED', async () => {
    const { manager, alice, carol, outsider, taskId } = await setup();
    await risk.pollEvents();
    const snapshot = await prisma.riskSnapshot.findFirstOrThrow({
      where: { taskId },
    });
    expect(snapshot.triggeredRules).toContain('R03');

    const forAlice = await alerts(alice);
    expect(forAlice.items).toEqual([
      expect.objectContaining({
        type: 'RISK',
        taskId,
        taskTitle: 'Viết bài',
        milestoneId: null,
        ruleId: 'R03',
        groupKey: 'RISK:R03',
        riskLevel: 'HIGH',
        currentSnapshotId: snapshot.id,
        status: 'OPEN',
        resolvedAt: null,
        unread: true,
      }),
    ]);
    expect((await alerts(manager)).total).toBe(1);
    expect((await alerts(carol)).total).toBe(0);
    expect((await alerts(outsider)).total).toBe(0);
    const recipients = await prisma.alertRecipient.findMany({
      orderBy: { recipientLabels: 'asc' },
    });
    expect(recipients.map((r) => r.recipientLabels)).toEqual([['A'], ['R']]);

    // Poll lại khi dữ liệu không đổi: không tạo alert trùng.
    await risk.pollEvents();
    expect(await prisma.alert.count()).toBe(1);

    const alertId = forAlice.items[0].id;
    const read = await api(app, alice)
      .post(`/alerts/${alertId}/read`)
      .expect(200);
    expect(read.body).toMatchObject({
      alertId,
      userId: alice.id,
      recipientLabels: ['R'],
    });
    expect(read.body.readAt).not.toBeNull();
    const again = await api(app, alice)
      .post(`/alerts/${alertId}/read`)
      .expect(200);
    expect(again.body.readAt).toBe(read.body.readAt);
    expect((await alerts(alice, '?unread=true')).total).toBe(0);
    expect((await alerts(manager, '?unread=true')).total).toBe(1);
    await api(app, carol).post(`/alerts/${alertId}/read`).expect(403);
    await api(app, outsider).post(`/alerts/${alertId}/read`).expect(404);
    await api(app, alice).get('/alerts?unread=maybe').expect(400);

    // Dời deadline xa: hết R03, alert chuyển RESOLVED và vẫn đọc được trong lịch sử.
    await moveDeadline(manager, taskId, 30 * 24);
    await risk.pollEvents();
    const resolved = await alerts(alice, '?status=RESOLVED');
    expect(resolved.items).toEqual([
      expect.objectContaining({ id: alertId, status: 'RESOLVED' }),
    ]);
    expect(resolved.items[0].resolvedAt).not.toBeNull();
    expect((await alerts(alice, '?resolved=false')).total).toBe(0);
  });

  it('EARLY_DEPENDENCY: chỉ khi predecessor trực tiếp có snapshot hiện hành MEDIUM/HIGH; không chép riskLevel, không lộ ID predecessor', async () => {
    const { manager, alice, teamId, taskId } = await setup();
    const successorId = await newTask(manager, teamId, 'Đăng bài', 30 * 24);
    const after = await newTask(manager, teamId, 'Báo cáo', 30 * 24);
    await api(app, manager)
      .post(`/tasks/${successorId}/dependencies`)
      .send({ predecessorTaskId: taskId, expectedVersion: 1 })
      .expect(201);
    await api(app, manager)
      .post(`/tasks/${after}/dependencies`)
      .send({ predecessorTaskId: successorId, expectedVersion: 1 })
      .expect(201);
    await risk.pollEvents();

    const early = (await alerts(manager, '?type=EARLY_DEPENDENCY')).items;
    // Chỉ successor trực tiếp; "Báo cáo" (gián tiếp) không nhận.
    expect(early).toEqual([
      expect.objectContaining({
        taskId: successorId,
        ruleId: null,
        riskLevel: null,
        currentSnapshotId: null,
      }),
    ]);
    expect(early[0].groupKey).toMatch(/^EARLY_DEPENDENCY:[0-9a-f]{16}$/);
    expect(early[0].groupKey).not.toContain(taskId);
    // Successor không có R: alice (R của predecessor) không nhận alert của successor.
    expect((await alerts(alice, '?type=EARLY_DEPENDENCY')).total).toBe(0);
    // Risk của successor không bị đổi vì predecessor.
    const successorSnapshot = await prisma.riskSnapshot.findFirstOrThrow({
      where: { taskId: successorId },
    });
    expect(successorSnapshot.riskLevel).toBe('LOW');

    // Predecessor về LOW (chưa DONE): alert hết hiệu lực.
    await moveDeadline(manager, taskId, 30 * 24);
    await risk.pollEvents();
    expect(
      (await alerts(manager, '?type=EARLY_DEPENDENCY&status=OPEN')).total,
    ).toBe(0);
    expect(
      (await alerts(manager, '?type=EARLY_DEPENDENCY&status=RESOLVED')).total,
    ).toBe(1);
  });

  it('MILESTONE_CONFIRMATION: milestone READY nhắc Manager (taskId null), không tạo risk; COMPLETED thì RESOLVED', async () => {
    const { manager, alice, teamId } = await setup();
    const milestone = await prisma.milestone.create({
      data: {
        teamId,
        name: 'Ra mắt',
        deadlineAt: new Date(Date.now() + 10 * 24 * HOUR),
      },
    });
    const doneId = await newTask(manager, teamId, 'Đã xong', 5 * 24);
    await prisma.task.update({
      where: { id: doneId },
      data: {
        milestoneId: milestone.id,
        status: 'DONE',
        progress: 100,
        completedAt: new Date(),
      },
    });
    await risk.pollEvents();

    const forManager = (await alerts(manager, '?type=MILESTONE_CONFIRMATION'))
      .items;
    expect(forManager).toEqual([
      expect.objectContaining({
        taskId: null,
        taskTitle: null,
        milestoneId: milestone.id,
        milestoneName: 'Ra mắt',
        groupKey: `MILESTONE_CONFIRMATION:${milestone.id}`,
        riskLevel: null,
        status: 'OPEN',
      }),
    ]);
    expect((await alerts(alice, '?type=MILESTONE_CONFIRMATION')).total).toBe(0);
    expect(await prisma.riskSnapshot.count({ where: { taskId: doneId } })).toBe(
      0,
    );

    await prisma.milestone.update({
      where: { id: milestone.id },
      data: {
        status: 'COMPLETED',
        confirmedAt: new Date(),
        confirmedByUserId: manager.id,
      },
    });
    await risk.pollEvents();
    expect(
      (await alerts(manager, '?type=MILESTONE_CONFIRMATION&resolved=true'))
        .items[0],
    ).toMatchObject({ milestoneId: milestone.id, status: 'RESOLVED' });
  });

  it('mất quyền team thì không còn thấy alert dù vẫn là người nhận', async () => {
    const { alice, teamId } = await setup();
    await risk.pollEvents();
    expect((await alerts(alice)).total).toBe(1);
    await prisma.teamMembership.updateMany({
      where: { teamId, userId: alice.id },
      data: { status: 'INACTIVE' },
    });
    expect((await alerts(alice)).total).toBe(0);
  });

  it('C53-RV04: mức MEDIUM tăng HIGH sau khi đã đọc thì chưa đọc trở lại; chỉ đổi snapshot thì giữ readAt', async () => {
    const { manager, alice, taskId } = await setup();
    const patch = async (change: object) => {
      const { version } = await prisma.task.findUniqueOrThrow({
        where: { id: taskId },
      });
      await api(app, manager)
        .patch(`/tasks/${taskId}`)
        .send({ ...change, expectedVersion: version })
        .expect(200);
      await risk.pollEvents();
    };
    const only = async (who: TestUser) => (await alerts(who)).items[0]!;

    await patch({ priority: 'MEDIUM' });
    const first = await only(alice);
    expect(first).toMatchObject({ riskLevel: 'MEDIUM', unread: true });
    await api(app, alice).post(`/alerts/${first.id}/read`).expect(200);

    await patch({ priority: 'LOW' });
    const sameLevel = await only(alice);
    expect(sameLevel).toMatchObject({
      id: first.id,
      riskLevel: 'MEDIUM',
      unread: false,
    });
    expect(sameLevel.currentSnapshotId).not.toBe(first.currentSnapshotId);

    await patch({ priority: 'CRITICAL' });
    expect(await only(alice)).toMatchObject({
      id: first.id,
      riskLevel: 'HIGH',
      status: 'OPEN',
      resolvedAt: null,
      unread: true,
    });

    // Giảm mức không làm alert đã đọc thành chưa đọc.
    await api(app, alice).post(`/alerts/${first.id}/read`).expect(200);
    await patch({ priority: 'LOW' });
    expect(await only(alice)).toMatchObject({
      riskLevel: 'MEDIUM',
      unread: false,
    });
  });

  it.each([
    [
      'mất quyền team',
      404,
      (tx: Prisma.TransactionClient, _alertId: string, userId: string) =>
        tx.teamMembership.updateMany({
          where: { userId },
          data: { status: 'INACTIVE' },
        }),
    ],
    [
      'không còn là người nhận',
      403,
      (tx: Prisma.TransactionClient, alertId: string, userId: string) =>
        tx.alertRecipient.deleteMany({ where: { alertId, userId } }),
    ],
  ] as const)(
    'C53-RV05: %s đồng thời với mark-read thì trả %i, không ghi readAt',
    async (_, status, revoke) => {
      const { alice } = await setup();
      await risk.pollEvents();
      const alertId = (await alerts(alice)).items[0]!.id;
      let pending!: Promise<{ status: number }>;
      await prisma.$transaction(async (tx) => {
        await revoke(tx, alertId, alice.id);
        pending = api(app, alice)
          .post(`/alerts/${alertId}/read`)
          .then((res) => res);
        // Chỉ commit khi mark-read đã chờ đúng dòng đang bị khóa.
        for (let i = 0; ; i++) {
          const [{ n }] = await prisma.$queryRaw<[{ n: number }]>`
            SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          if (n > 0) break;
          if (i > 100) throw new Error('mark-read không chờ khóa');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      });
      expect((await pending).status).toBe(status);
      expect(
        await prisma.alertRecipient.count({
          where: { alertId, userId: alice.id, readAt: { not: null } },
        }),
      ).toBe(0);
    },
  );
});
