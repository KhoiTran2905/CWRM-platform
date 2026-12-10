import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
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

interface Row {
  id: string;
  actorUserId: string | null;
  actorKind: string;
  objectType: string;
  objectId: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

describe('CWRM-34 · GET /tasks/{taskId}/history với PostgreSQL', () => {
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

  /** manager là A; alice, bob, carol cùng team Content; outsider cùng workspace nhưng ngoài team; stranger là Manager workspace khác. */
  async function setup() {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const outsider = await user(app, 'out@example.com', 'Outsider');
    const stranger = await user(app, 'stranger@example.com', 'Stranger');
    const workspaceId = await createWorkspace(app, manager);
    await createWorkspace(app, stranger, 'Workspace khác');
    for (const member of [alice, bob, carol, outsider])
      await joinWorkspace(app, manager, member, workspaceId);
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, alice, bob, carol])
      await addToTeam(app, manager, teamId, member);
    return { manager, alice, bob, carol, outsider, stranger, teamId };
  }

  async function newTask(
    manager: TestUser,
    teamId: string,
    title: string,
    assignmentMode = 'DIRECT',
  ) {
    const response = await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title,
        accountableUserId: manager.id,
        priority: 'MEDIUM',
        deadlineAt: '2027-01-15T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople: 2,
        assignmentMode,
      })
      .expect(201);
    return response.body.id as string;
  }

  const version = async (taskId: string) =>
    (await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).version;

  /** Gửi lệnh ghi lên task kèm expectedVersion hiện tại. */
  async function act(
    caller: TestUser,
    taskId: string,
    path: string,
    body: object = {},
  ) {
    const response = await api(app, caller)
      .post(`/tasks/${taskId}${path}`)
      .send({ ...body, expectedVersion: await version(taskId) });
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    return response.body;
  }

  /** Giao rồi Accept; trả về assignment ID theo người. */
  async function assign(manager: TestUser, taskId: string, who: TestUser[]) {
    const offers = (await act(manager, taskId, '/direct-assignments', {
      userIds: who.map((w) => w.id),
    })) as { id: string; userId: string }[];
    const ids: string[] = [];
    for (const w of who) {
      const { id } = offers.find((o) => o.userId === w.id)!;
      await api(app, w)
        .post(`/assignments/${id}/respond`)
        .send({ response: 'ACCEPTED', expectedVersion: 1 })
        .expect(200);
      ids.push(id);
    }
    return ids;
  }

  async function history(caller: TestUser, taskId: string) {
    const { body } = await api(app, caller)
      .get(`/tasks/${taskId}/history?pageSize=100`)
      .expect(200);
    expect(body).toMatchObject({ page: 1, pageSize: 100 });
    expect(body.total).toBe(body.items.length);
    return body.items as Row[];
  }

  it('gom đủ nguồn của đúng task, mới nhất trước; dependency đã gỡ vẫn còn; không lẫn task khác', async () => {
    const { manager, alice, carol, teamId } = await setup();
    const taskId = await newTask(manager, teamId, 'Viết bài');
    const other = await newTask(manager, teamId, 'Task khác');
    const [aliceR] = await assign(manager, taskId, [alice]);
    await assign(manager, other, [carol]);

    const dependency = await act(manager, taskId, '/dependencies', {
      predecessorTaskId: other,
    });
    await api(app, manager)
      .post(`/dependencies/${dependency.id}/remove`)
      .send({ reason: 'Không cần chờ nữa' })
      .expect(204);
    await act(manager, taskId, '/start');
    const item = await api(app, alice)
      .post(`/assignments/${aliceR}/checklist-items`)
      .send({ title: 'Dàn ý' })
      .expect(201);
    await api(app, alice)
      .patch(`/checklist-items/${item.body.id}`)
      .send({ isDone: true, expectedVersion: 1 })
      .expect(200);
    await api(app, alice)
      .post(`/tasks/${taskId}/work-updates`)
      .send({ content: 'Xong dàn ý' })
      .expect(201);
    await api(app, alice)
      .post(`/tasks/${taskId}/blockers`)
      .send({ cause: 'Chờ ảnh', impact: 'Trễ' })
      .expect(201);

    const rows = await history(carol, taskId);
    expect(rows.map((r) => r.action).sort()).toEqual([
      'ASSIGNMENT_ACCEPTED',
      'ASSIGNMENT_CREATED',
      'BLOCKER_OPENED',
      'CHECKLIST_CHANGED',
      'TASK_CREATED',
      'TASK_DEPENDENCY_ADDED',
      'TASK_DEPENDENCY_REMOVED',
      'TASK_STARTED',
      'WORK_UPDATE_CREATED',
    ]);
    const times = rows.map((r) => Date.parse(r.createdAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(rows.at(-1)).toMatchObject({
      action: 'TASK_CREATED',
      actorUserId: manager.id,
      actorKind: 'USER',
      objectType: 'TASK',
      objectId: taskId,
      before: null,
      after: { title: 'Viết bài', status: 'TO_DO' },
      reason: null,
    });
    expect(rows.find((r) => r.action === 'TASK_STARTED')).toMatchObject({
      before: { status: 'TO_DO' },
      after: { status: 'IN_PROGRESS' },
    });
    expect(
      rows.find((r) => r.action === 'TASK_DEPENDENCY_REMOVED'),
    ).toMatchObject({ reason: 'Không cần chờ nữa' });
    // Task làm predecessor không nhận dòng dependency của successor.
    expect(
      (await history(carol, other)).map((r) => r.objectType),
    ).not.toContain('TASK_DEPENDENCY');
    // UUID viết hoa trên URL cho cùng kết quả.
    expect(await history(carol, taskId.toUpperCase())).toEqual(rows);
  });

  it('rút việc: Manager và người xin rút thấy đủ; Member khác không thấy yêu cầu, lý do hay ID yêu cầu', async () => {
    const { manager, alice, bob, carol, teamId } = await setup();
    const taskId = await newTask(manager, teamId, 'Viết bài');
    const [aliceR] = await assign(manager, taskId, [alice, bob]);
    const request = await api(app, alice)
      .post(`/assignments/${aliceR}/withdrawal-requests`)
      .send({ reason: 'BI-MAT xin nghỉ', expectedVersion: 2 });
    expect(request.status, JSON.stringify(request.body)).toBe(201);
    const approved = await api(app, manager)
      .post(`/withdrawal-requests/${request.body.id}/approve`)
      .send({ decisionReason: 'BI-MAT đồng ý', expectedVersion: 1 });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);

    for (const caller of [manager, alice]) {
      const rows = await history(caller, taskId);
      expect(
        rows.find((r) => r.action === 'WITHDRAWAL_REQUESTED'),
      ).toMatchObject({ reason: 'BI-MAT xin nghỉ' });
      expect(
        rows.find((r) => r.action === 'ASSIGNMENT_WITHDRAWN'),
      ).toMatchObject({
        reason: 'BI-MAT đồng ý',
        after: { withdrawalRequestId: request.body.id },
      });
    }
    const managerTotal = (await history(manager, taskId)).length;
    for (const caller of [bob, carol]) {
      const rows = await history(caller, taskId);
      expect(rows.map((r) => r.objectType)).not.toContain('WITHDRAWAL_REQUEST');
      // total cũng đã lọc, không để lộ số yêu cầu bị ẩn.
      expect(rows).toHaveLength(managerTotal - 2);
      const withdrawn = rows.find((r) => r.action === 'ASSIGNMENT_WITHDRAWN')!;
      expect(withdrawn).toMatchObject({
        reason: null,
        after: { status: 'ACCEPTED', endedReason: 'WITHDRAWN' },
      });
      expect(JSON.stringify(rows)).not.toContain('BI-MAT');
      expect(JSON.stringify(rows)).not.toContain(request.body.id);
    }
  });

  it('Open Work: Member chỉ thấy request của mình; trường audit ngoài allowlist chỉ Manager thấy', async () => {
    const { manager, alice, bob, teamId } = await setup();
    const taskId = await newTask(manager, teamId, 'Mở nhận', 'OPEN_WORK');
    await act(manager, taskId, '/open-work/open');
    const request = await act(alice, taskId, '/open-work/requests', {
      reason: 'BI-MAT muốn làm',
    });
    await api(app, manager)
      .post(`/open-work-requests/${request.id}/reject`)
      .send({ reason: 'BI-MAT chưa phù hợp' })
      .expect(200);
    await prisma.auditLog.create({
      data: {
        actorKind: 'SYSTEM',
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_TUONG_LAI',
        afterValue: { status: 'TO_DO', truongMoi: 'BI-MAT' },
        createdAt: new Date(),
      },
    });

    for (const caller of [manager, alice])
      expect(
        (await history(caller, taskId))
          .filter((r) => r.objectType === 'OPEN_WORK_REQUEST')
          .map((r) => r.reason!)
          .sort((a, b) => a.localeCompare(b, 'vi')),
      ).toEqual(['BI-MAT chưa phù hợp', 'BI-MAT muốn làm']);
    const bobRows = await history(bob, taskId);
    expect(JSON.stringify(bobRows)).not.toContain('BI-MAT');
    expect(bobRows.map((r) => r.objectType)).not.toContain('OPEN_WORK_REQUEST');

    const future = (rows: Row[]) =>
      rows.find((r) => r.action === 'TASK_TUONG_LAI');
    expect(future(bobRows)).toMatchObject({
      actorKind: 'SYSTEM',
      actorUserId: null,
      before: null,
    });
    expect(future(bobRows)!.after).toEqual({ status: 'TO_DO' });
    expect(future(await history(manager, taskId))!.after).toEqual({
      status: 'TO_DO',
      truongMoi: 'BI-MAT',
    });
  });

  it('lý do kết thúc assignment chỉ người đó và Manager thấy; lý do từ chối và lý do trên task thì cả team thấy', async () => {
    const { manager, alice, bob, carol, teamId } = await setup();
    const taskId = await newTask(manager, teamId, 'Viết bài');
    const [aliceR] = await assign(manager, taskId, [alice]);
    const offers = await act(manager, taskId, '/direct-assignments', {
      userIds: [bob.id],
    });
    await api(app, bob)
      .post(`/assignments/${offers[0].id}/respond`)
      .send({ response: 'DECLINED', reason: 'Đang bận', expectedVersion: 1 })
      .expect(200);
    await act(manager, taskId, '/start');
    await act(manager, taskId, '/block', { reason: 'Chờ khách' });
    // Cần một R khác trước khi kết thúc R cuối cùng.
    await assign(manager, taskId, [carol]);
    await api(app, manager)
      .post(`/assignments/${aliceR}/manager-end`)
      .send({ reason: 'BI-MAT không đạt', expectedVersion: 2 })
      .expect(200);

    const reason = async (caller: TestUser, action: string) =>
      (await history(caller, taskId)).find((r) => r.action === action)!.reason;
    expect(await reason(manager, 'ASSIGNMENT_ENDED')).toBe('BI-MAT không đạt');
    expect(await reason(alice, 'ASSIGNMENT_ENDED')).toBe('BI-MAT không đạt');
    expect(await reason(bob, 'ASSIGNMENT_ENDED')).toBeNull();
    expect(await reason(carol, 'ASSIGNMENT_DECLINED')).toBe('Đang bận');
    expect(await reason(carol, 'TASK_BLOCKED')).toBe('Chờ khách');
  });

  it('ACL: 401, 404 ngoài team/workspace hoặc đã rời team, 400 tham số sai; chỉ đọc', async () => {
    const { manager, carol, outsider, stranger, teamId } = await setup();
    const taskId = await newTask(manager, teamId, 'Viết bài');
    const path = `/tasks/${taskId}/history`;
    await api(app).get(path).expect(401);
    for (const caller of [outsider, stranger]) {
      const { body } = await api(app, caller).get(path).expect(404);
      expect(body.error.code).toBe('NOT_FOUND');
    }
    await api(app, manager)
      .get('/tasks/00000000-0000-4000-8000-000000000000/history')
      .expect(404);
    await api(app, manager).get('/tasks/khong-phai-uuid/history').expect(400);
    await api(app, manager).get(`${path}?pageSize=101`).expect(400);
    await api(app, manager).post(path).send({}).expect(404);
    await api(app, manager).delete(path).expect(404);

    await api(app, carol).get(path).expect(200);
    await prisma.teamMembership.updateMany({
      where: { teamId, userId: carol.id },
      data: { status: 'INACTIVE' },
    });
    await api(app, carol).get(path).expect(404);
  });

  it('phân trang ổn định khi nhiều dòng trùng thời điểm: không sót, không trùng', async () => {
    const { manager, teamId } = await setup();
    const taskId = await newTask(manager, teamId, 'Viết bài');
    const createdAt = new Date();
    await prisma.auditLog.createMany({
      data: Array.from({ length: 6 }, (_, i) => ({
        actorKind: 'SYSTEM' as const,
        objectType: 'TASK',
        objectId: taskId,
        action: `TASK_X${i}`,
        createdAt,
      })),
    });
    const seen: string[] = [];
    for (const page of [1, 2, 3, 4]) {
      const { body } = await api(app, manager)
        .get(`/tasks/${taskId}/history?page=${page}&pageSize=2`)
        .expect(200);
      expect(body).toMatchObject({ page, pageSize: 2, total: 7 });
      seen.push(...(body.items as Row[]).map((r) => r.id));
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });
});
