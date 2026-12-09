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

describe('WP-026 · RACI, checklist, xác nhận và Review với PostgreSQL', () => {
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
   * Team Content gồm manager (A), boss (Manager thứ hai), alice, bob, carol; task có R Accepted là những người
   * trong `responsible`. carol ở trong team nhưng không phải R; outsider ở workspace nhưng ngoài team.
   */
  async function setup(responsible: Array<'alice' | 'bob'>) {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const boss = await user(app, 'boss@example.com', 'Sếp');
    const alice = await user(app, 'alice@example.com', 'Alice');
    const bob = await user(app, 'bob@example.com', 'Bob');
    const carol = await user(app, 'carol@example.com', 'Carol');
    const outsider = await user(app, 'out@example.com', 'Outsider');
    const people = { alice, bob };
    const workspaceId = await createWorkspace(app, manager);
    for (const member of [boss, alice, bob, carol, outsider]) {
      await joinWorkspace(app, manager, member, workspaceId);
    }
    await api(app, manager)
      .patch(`/workspaces/${workspaceId}/members/${boss.id}`)
      .send({ role: 'MANAGER' })
      .expect(200);
    const teamId = await createTeam(app, manager, workspaceId, 'Content');
    for (const member of [manager, boss, alice, bob, carol]) {
      await addToTeam(app, manager, teamId, member);
    }
    const created = await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title: 'Viết bài',
        accountableUserId: manager.id,
        priority: 'MEDIUM',
        deadlineAt: '2026-12-15T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople: 2,
        assignmentMode: 'DIRECT',
      })
      .expect(201);
    const taskId = created.body.id as string;
    const r: Record<string, Ref> = {};
    if (responsible.length > 0) {
      const offers = (
        await api(app, manager)
          .post(`/tasks/${taskId}/direct-assignments`)
          .send({
            userIds: responsible.map((name) => people[name].id),
            expectedVersion: 1,
          })
          .expect(201)
      ).body as Ref[];
      for (const [i, name] of responsible.entries()) {
        r[name] = (
          await api(app, people[name])
            .post(`/assignments/${offers[i].id}/respond`)
            .send({ response: 'ACCEPTED', expectedVersion: 1 })
            .expect(200)
        ).body;
      }
    }
    return {
      manager,
      boss,
      alice,
      bob,
      carol,
      outsider,
      workspaceId,
      teamId,
      taskId,
      r,
    };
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

  async function assignmentVersion(id: string) {
    return (await prisma.assignment.findUniqueOrThrow({ where: { id } }))
      .version;
  }

  async function confirm(caller: TestUser, assignmentId: string, status = 200) {
    return api(app, caller)
      .post(`/assignments/${assignmentId}/confirm`)
      .send({ expectedVersion: await assignmentVersion(assignmentId) })
      .expect(status);
  }

  async function submit(caller: TestUser, taskId: string, status = 200) {
    const { version } = await task(caller, taskId);
    return api(app, caller)
      .post(`/tasks/${taskId}/submit-review`)
      .send({ expectedVersion: version, resultText: 'Bản nháp cuối' })
      .expect(status);
  }

  it('RACI: Manager thay C/I trong team, Member nhận 403, người ngoài team 400, gửi lại cùng tập là no-op', async () => {
    const { manager, alice, bob, carol, outsider, taskId } = await setup([
      'alice',
    ]);
    expect(
      (await api(app, carol).get(`/tasks/${taskId}/raci`).expect(200)).body,
    ).toEqual({
      accountableUserId: manager.id,
      responsibleUserIds: [alice.id],
      consultantUserIds: [],
      informedUserIds: [],
    });
    await api(app, outsider).get(`/tasks/${taskId}/raci`).expect(404);

    const body = (version: number, c: string[], i: string[]) => ({
      consultantUserIds: c,
      informedUserIds: i,
      expectedVersion: version,
    });
    let { version } = await task(manager, taskId);
    await api(app, alice)
      .put(`/tasks/${taskId}/raci/contacts`)
      .send(body(version, [bob.id], []))
      .expect(403);
    const invalid = await api(app, manager)
      .put(`/tasks/${taskId}/raci/contacts`)
      .send(body(version, [outsider.id], []))
      .expect(400);
    expect(invalid.body.error.details.invalidUserIds).toEqual([outsider.id]);

    const set = await api(app, manager)
      .put(`/tasks/${taskId}/raci/contacts`)
      .send(body(version, [bob.id], [carol.id, bob.id]))
      .expect(200);
    expect(set.body).toMatchObject({
      consultantUserIds: [bob.id],
      informedUserIds: [bob.id, carol.id].sort(),
    });
    const after = await task(manager, taskId);
    expect(after.version).toBe(version + 1);
    expect(after.consultantUserIds).toEqual([bob.id]);
    expect(after.informedUserIds).toEqual([bob.id, carol.id].sort());
    version = after.version;
    await api(app, manager)
      .put(`/tasks/${taskId}/raci/contacts`)
      .send(body(version, [bob.id], [carol.id, bob.id]))
      .expect(200);
    expect((await task(manager, taskId)).version).toBe(version);
    expect(await auditActions(prisma, taskId)).toContain(
      'TASK_RACI_CONTACTS_CHANGED',
    );
  });

  it('chuyển A: đích phải là Manager ACTIVE trong team, lý do lưu audit; Member nhận 403', async () => {
    const { manager, boss, alice, taskId } = await setup(['alice']);
    const { version } = await task(manager, taskId);
    const send = (caller: TestUser, to: string, v = version) =>
      api(app, caller)
        .post(`/tasks/${taskId}/accountable`)
        .send({
          newAccountableUserId: to,
          reason: 'Đổi người duyệt',
          expectedVersion: v,
        });
    await send(alice, boss.id).expect(403);
    const notManager = await send(manager, alice.id).expect(422);
    expect(notManager.body.error.code).toBe('ACCOUNTABLE_NOT_MANAGER');
    const res = await send(manager, boss.id).expect(200);
    expect(res.body.accountableUserId).toBe(boss.id);
    const after = await task(manager, taskId);
    expect(after).toMatchObject({
      accountableUserId: boss.id,
      version: version + 1,
    });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { objectId: taskId, action: 'TASK_ACCOUNTABLE_TRANSFERRED' },
    });
    expect(log.reason).toBe('Đổi người duyệt');
    await send(manager, manager.id, version).expect(409);
  });

  it('checklist: chỉ chủ R sửa, người khác chỉ xem; đổi isDone thật khi IN_PROGRESS mới reset R13', async () => {
    const { manager, alice, bob, carol, taskId, r } = await setup([
      'alice',
      'bob',
    ]);
    const add = (caller: TestUser, title: string, status = 201) =>
      api(app, caller)
        .post(`/assignments/${r.alice.id}/checklist-items`)
        .send({ title })
        .expect(status);
    await add(bob, 'Không được', 403);
    await add(manager, 'Không được', 403);
    const first = (await add(alice, 'Dàn ý')).body;
    const second = (await add(alice, '  Viết thân bài  ')).body;
    expect(first).toMatchObject({ position: 0, isDone: false, version: 1 });
    expect(second).toMatchObject({ position: 1, title: 'Viết thân bài' });
    await add(alice, '   ', 400);

    const groups = await api(app, carol)
      .get(`/tasks/${taskId}/checklists`)
      .expect(200);
    expect(groups.body).toMatchObject({ page: 1, total: 2 });
    // Hai R được giao cùng request nên trùng createdAt; tìm nhóm theo assignmentId.
    const group = (id: string) =>
      groups.body.items.find(
        (g: { assignmentId: string }) => g.assignmentId === id,
      );
    expect(group(r.alice.id)).toMatchObject({
      userId: alice.id,
      displayName: 'Alice',
      confirmedAt: null,
      items: [{ id: first.id }, { id: second.id }],
    });
    expect(group(r.bob.id)).toMatchObject({ items: [] });

    // TO_DO: đổi isDone không phải hoạt động R13.
    const done = await api(app, alice)
      .patch(`/checklist-items/${first.id}`)
      .send({ isDone: true, expectedVersion: 1 })
      .expect(200);
    expect(done.body).toMatchObject({ isDone: true, version: 2 });
    expect((await task(alice, taskId)).lastQualifyingActivityAt).toBeNull();
    await api(app, bob)
      .patch(`/checklist-items/${first.id}`)
      .send({ isDone: false, expectedVersion: 2 })
      .expect(403);
    await api(app, alice)
      .patch(`/checklist-items/${first.id}`)
      .send({ isDone: false, expectedVersion: 1 })
      .expect(409);

    await start(alice, taskId);
    const noop = await api(app, alice)
      .patch(`/checklist-items/${first.id}`)
      .send({ isDone: true, title: 'Dàn ý', expectedVersion: 2 })
      .expect(200);
    expect(noop.body.version).toBe(2);
    expect((await task(alice, taskId)).lastQualifyingActivityAt).toBeNull();
    const before = (await task(alice, taskId)).version;
    await api(app, alice)
      .patch(`/checklist-items/${first.id}`)
      .send({ isDone: false, expectedVersion: 2 })
      .expect(200);
    const after = await task(alice, taskId);
    expect(after.lastQualifyingActivityType).toBe('CHECKLIST_CHANGED');
    expect(after.lastQualifyingActivityAt).not.toBeNull();
    // Hoạt động R13 không tăng version task.
    expect(after.version).toBe(before);
    // C51-RV01: mỗi thay đổi thật có audit cùng transaction (TO_DO và IN_PROGRESS), no-op không ghi.
    const audits = await prisma.auditLog.findMany({
      where: { objectType: 'CHECKLIST_ITEM', objectId: first.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.map((a) => a.action)).toEqual([
      'CHECKLIST_CHANGED',
      'CHECKLIST_CHANGED',
    ]);
    expect(audits[1]).toMatchObject({
      actorUserId: alice.id,
      beforeValue: { isDone: true, version: 2 },
      afterValue: {
        isDone: false,
        version: 3,
        assignmentId: r.alice.id,
        taskId,
        taskVersion: before,
      },
    });
    expect(audits[1].createdAt.toISOString()).toBe(
      after.lastQualifyingActivityAt,
    );

    // Thêm vào cuối khi position cuối đã chạm giới hạn INTEGER: 400, không phải 500.
    await api(app, alice)
      .post(`/assignments/${r.alice.id}/checklist-items`)
      .send({ title: 'Cuối danh sách', position: 2147483647 })
      .expect(201);
    const overflow = await add(alice, 'Tràn', 400);
    expect(overflow.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { fields: { position: expect.any(Array) } },
    });

    await api(app, alice)
      .delete(`/checklist-items/${second.id}`)
      .send({ expectedVersion: 99 })
      .expect(409);
    await api(app, alice)
      .delete(`/checklist-items/${second.id}`)
      .send({ expectedVersion: 1 })
      .expect(204);
    await api(app, alice)
      .patch(`/checklist-items/${second.id}`)
      .send({ isDone: true, expectedVersion: 1 })
      .expect(404);
  });

  it('Start: cần R Accepted; Manager hoặc R được Start, người khác 403; Start lần hai 422', async () => {
    const empty = await setup([]);
    const res = await start(empty.manager, empty.taskId, 422);
    expect(res.body.error.code).toBe('NO_ACCEPTED_RESPONSIBLE');
    await clearPublicTables(prisma);

    const { manager, alice, carol, taskId } = await setup(['alice']);
    expect((await task(alice, taskId)).availableActions).toContain('START');
    expect((await task(carol, taskId)).availableActions).not.toContain('START');
    await start(carol, taskId, 403);
    const started = (await start(alice, taskId)).body;
    expect(started).toMatchObject({ status: 'IN_PROGRESS' });
    expect(started.startedAt).not.toBeNull();
    expect(started.currentInProgressSince).toBe(started.startedAt);
    const again = await start(manager, taskId, 422);
    expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(await auditActions(prisma, taskId)).toContain('TASK_STARTED');
  });

  it('xác nhận: chỉ khi IN_PROGRESS, checklist dở chỉ cảnh báo, xác nhận thật reset R13, hủy xác nhận gỡ confirmedAt', async () => {
    const { alice, bob, taskId, r } = await setup(['alice', 'bob']);
    const tooEarly = await confirm(alice, r.alice.id, 422);
    expect(tooEarly.body.error.code).toBe('INVALID_STATE_TRANSITION');
    await api(app, alice)
      .post(`/assignments/${r.alice.id}/checklist-items`)
      .send({ title: 'Kiểm tra chính tả' })
      .expect(201);
    await start(alice, taskId);
    await confirm(bob, r.alice.id, 403);

    const res = (await confirm(alice, r.alice.id)).body;
    expect(res.warnings).toEqual([
      { code: 'CHECKLIST_INCOMPLETE', incompleteItemCount: 1 },
    ]);
    expect(res.assignment.confirmedAt).not.toBeNull();
    expect(res.task.lastQualifyingActivityType).toBe('RESPONSIBLE_CONFIRMED');
    expect(res.task.availableActions).toContain('UNCONFIRM_ASSIGNMENT');
    const version = res.assignment.version;
    // Xác nhận lại là no-op.
    const again = (await confirm(alice, r.alice.id)).body;
    expect(again.assignment.version).toBe(version);

    const undone = await api(app, alice)
      .post(`/assignments/${r.alice.id}/unconfirm`)
      .send({ expectedVersion: version })
      .expect(200);
    expect(undone.body.assignment.confirmedAt).toBeNull();
    expect(undone.body.warnings).toEqual([]);
    expect(await auditActions(prisma, r.alice.id)).toEqual(
      expect.arrayContaining([
        'ASSIGNMENT_CONFIRMED',
        'ASSIGNMENT_UNCONFIRMED',
      ]),
    );
  });

  it('gửi Review: chỉ R; cần progress 100, mọi R đã xác nhận và không còn blocker OPEN', async () => {
    const { manager, alice, bob, taskId, r } = await setup(['alice', 'bob']);
    await start(alice, taskId);
    const progress = await submit(alice, taskId, 422);
    expect(progress.body.error.code).toBe('PROGRESS_NOT_COMPLETE');
    await prisma.task.update({
      where: { id: taskId },
      data: { progress: 100 },
    });
    await confirm(alice, r.alice.id);
    const missing = await submit(alice, taskId, 422);
    expect(missing.body.error).toMatchObject({
      code: 'RESPONSIBLE_CONFIRMATION_MISSING',
      details: { assignmentIds: [r.bob.id] },
    });
    await confirm(bob, r.bob.id);
    const blocker = await prisma.blocker.create({
      data: {
        taskId,
        assignmentId: r.bob.id,
        reportedByUserId: bob.id,
        cause: 'Chờ duyệt ảnh',
        impact: 'Chưa đăng được',
        status: 'OPEN',
        openedAt: new Date(),
        createdAt: new Date(),
      },
    });
    const view = await task(alice, taskId);
    expect(view.openBlockerCount).toBe(1);
    expect(view.availableActions).not.toContain('SUBMIT_REVIEW');
    const blocked = await submit(alice, taskId, 422);
    expect(blocked.body.error.code).toBe('OPEN_BLOCKERS_EXIST');
    await prisma.blocker.update({
      where: { id: blocker.id },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        resolvedByUserId: bob.id,
      },
    });
    expect((await task(alice, taskId)).availableActions).toContain(
      'SUBMIT_REVIEW',
    );
    await submit(manager, taskId, 403);
    const review = (await submit(alice, taskId)).body;
    expect(review).toMatchObject({
      status: 'REVIEW',
      resultText: 'Bản nháp cuối',
      currentInProgressSince: null,
    });
    expect(review.currentReviewSince).not.toBeNull();
    expect((await task(manager, taskId)).availableActions).toEqual(
      expect.arrayContaining(['APPROVE', 'RETURN']),
    );
  });

  it('Return chỉ reset xác nhận của R được chọn và mở đợt R13 mới; Approve chuyển DONE; chỉ A hiện hành được làm', async () => {
    const { manager, boss, alice, bob, taskId, r } = await setup([
      'alice',
      'bob',
    ]);
    await start(alice, taskId);
    await prisma.task.update({
      where: { id: taskId },
      data: { progress: 100 },
    });
    await confirm(alice, r.alice.id);
    await confirm(bob, r.bob.id);
    const submitted = (await submit(alice, taskId)).body;

    const ret = (caller: TestUser, ids: string[], v = submitted.version) =>
      api(app, caller).post(`/tasks/${taskId}/return`).send({
        reason: 'Thiếu nguồn trích dẫn',
        progress: 80,
        reworkAssignmentIds: ids,
        expectedVersion: v,
      });
    await ret(boss, [r.alice.id]).expect(403);
    await ret(alice, [r.alice.id]).expect(403);
    const invalid = await ret(manager, [r.alice.id, manager.id]).expect(400);
    expect(invalid.body.error.details.invalidAssignmentIds).toEqual([
      manager.id,
    ]);
    const returned = (await ret(manager, [r.alice.id]).expect(200)).body;
    expect(returned).toMatchObject({
      status: 'IN_PROGRESS',
      progress: 80,
      currentReviewSince: null,
    });
    expect(returned.currentInProgressSince > submitted.currentReviewSince).toBe(
      true,
    );
    const byId = Object.fromEntries(
      returned.responsibleUsers.map((u: { assignmentId: string }) => [
        u.assignmentId,
        u,
      ]),
    );
    expect(byId[r.alice.id].confirmedAt).toBeNull();
    expect(byId[r.bob.id].confirmedAt).not.toBeNull();
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { objectId: taskId, action: 'TASK_RETURNED' },
    });
    expect(log.reason).toBe('Thiếu nguồn trích dẫn');

    await prisma.task.update({
      where: { id: taskId },
      data: { progress: 100 },
    });
    await confirm(alice, r.alice.id);
    const again = (await submit(bob, taskId)).body;
    await api(app, boss)
      .post(`/tasks/${taskId}/approve`)
      .send({ expectedVersion: again.version })
      .expect(403);
    const done = await api(app, manager)
      .post(`/tasks/${taskId}/approve`)
      .send({ expectedVersion: again.version })
      .expect(200);
    expect(done.body).toMatchObject({
      status: 'DONE',
      currentReviewSince: null,
    });
    expect(done.body.completedAt).not.toBeNull();

    const afterDone = await api(app, manager)
      .put(`/tasks/${taskId}/raci/contacts`)
      .send({
        consultantUserIds: [],
        informedUserIds: [bob.id],
        expectedVersion: done.body.version,
      })
      .expect(422);
    expect(afterDone.body.error.code).toBe('INVALID_STATE_TRANSITION');
    await api(app, alice)
      .post(`/assignments/${r.alice.id}/checklist-items`)
      .send({ title: 'Muộn' })
      .expect(422);
  });

  it('hủy xác nhận đồng thời với gửi Review: task REVIEW thì mọi R vẫn đã xác nhận', async () => {
    const { alice, bob, taskId, r } = await setup(['alice', 'bob']);
    await start(alice, taskId);
    await prisma.task.update({
      where: { id: taskId },
      data: { progress: 100 },
    });
    await confirm(alice, r.alice.id);
    await confirm(bob, r.bob.id);
    const { version } = await task(alice, taskId);
    const results = await Promise.all([
      api(app, alice)
        .post(`/tasks/${taskId}/submit-review`)
        .send({ expectedVersion: version }),
      api(app, bob)
        .post(`/assignments/${r.bob.id}/unconfirm`)
        .send({ expectedVersion: await assignmentVersion(r.bob.id) }),
    ]);
    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    expect(results.filter((res) => res.status === 422)).toHaveLength(1);
    const row = await prisma.task.findUniqueOrThrow({
      where: { id: taskId },
      select: {
        status: true,
        assignments: {
          where: { status: 'ACCEPTED', endedAt: null },
          select: { confirmedAt: true },
        },
      },
    });
    if (row.status === 'REVIEW') {
      expect(row.assignments.every((a) => a.confirmedAt)).toBe(true);
    } else {
      expect(row.assignments.some((a) => !a.confirmedAt)).toBe(true);
    }
  });
});
