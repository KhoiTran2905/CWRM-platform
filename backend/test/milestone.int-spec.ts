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

describe('WP-015B · Milestone API với PostgreSQL', () => {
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

  /** Workspace có hai team: Content (manager, member) và Design (manager, designer); outsider ở ngoài. */
  async function setup() {
    const manager = await user(app, 'manager@example.com', 'Quản lý');
    const member = await user(app, 'member@example.com', 'Thành viên');
    const designer = await user(app, 'designer@example.com', 'Thiết kế');
    const outsider = await user(app, 'outsider@example.com', 'Người ngoài');
    const workspaceId = await createWorkspace(app, manager);
    await joinWorkspace(app, manager, member, workspaceId);
    await joinWorkspace(app, manager, designer, workspaceId);
    const contentTeam = await createTeam(app, manager, workspaceId, 'Content');
    const designTeam = await createTeam(app, manager, workspaceId, 'Design');
    await addToTeam(app, manager, contentTeam, manager);
    await addToTeam(app, manager, contentTeam, member);
    await addToTeam(app, manager, designTeam, manager);
    await addToTeam(app, manager, designTeam, designer);
    return { manager, member, designer, outsider, contentTeam, designTeam };
  }

  async function createMilestone(
    manager: TestUser,
    teamId: string,
    extra = {},
  ): Promise<{ id: string; version: number }> {
    const response = await api(app, manager)
      .post(`/teams/${teamId}/milestones`)
      .send({ name: 'Ra mắt', deadlineAt: '2026-12-20T10:00:00Z', ...extra })
      .expect(201);
    return response.body as { id: string; version: number };
  }

  async function createTask(
    manager: TestUser,
    teamId: string,
    milestoneId: string,
  ): Promise<string> {
    const response = await api(app, manager)
      .post('/tasks')
      .send({
        teamId,
        title: 'Viết bài',
        accountableUserId: manager.id,
        priority: 'MEDIUM',
        deadlineAt: '2026-12-15T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople: 1,
        assignmentMode: 'DIRECT',
        milestoneId,
      })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  /** Chưa có API chuyển status (Guard status thuộc WP khác) nên đặt DONE trực tiếp trong DB. */
  async function markDone(taskId: string) {
    await prisma.task.update({
      where: { id: taskId },
      data: { status: 'DONE', progress: 100, completedAt: new Date() },
    });
  }

  describe('POST /teams/{teamId}/milestones', () => {
    it('Manager tạo milestone OPEN, version 1, trim name, mô tả rỗng thành null; ghi audit', async () => {
      const { manager, contentTeam } = await setup();
      const created = await api(app, manager)
        .post(`/teams/${contentTeam}/milestones`)
        .send({
          name: '  Ra mắt chiến dịch  ',
          description: '',
          deadlineAt: '2026-12-20T17:00:00+07:00',
        })
        .expect(201);
      expect(created.body).toEqual({
        id: expect.any(String),
        teamId: contentTeam,
        name: 'Ra mắt chiến dịch',
        description: null,
        deadlineAt: '2026-12-20T10:00:00.000Z',
        status: 'OPEN',
        doneTaskCount: 0,
        totalTaskCount: 0,
        confirmedAt: null,
        confirmedByUserId: null,
        version: 1,
      });
      expect(await auditActions(prisma, created.body.id)).toEqual([
        'MILESTONE_CREATED',
      ]);
    });

    it('Member trong team 403; người ngoài team hoặc ngoài workspace 404; chưa đăng nhập 401', async () => {
      const { member, designer, outsider, contentTeam } = await setup();
      const body = { name: 'Ra mắt', deadlineAt: '2026-12-20T10:00:00Z' };
      await api(app, member)
        .post(`/teams/${contentTeam}/milestones`)
        .send(body)
        .expect(403);
      await api(app, designer)
        .post(`/teams/${contentTeam}/milestones`)
        .send(body)
        .expect(404);
      await api(app, outsider)
        .post(`/teams/${contentTeam}/milestones`)
        .send(body)
        .expect(404);
      await api(app)
        .post(`/teams/${contentTeam}/milestones`)
        .send(body)
        .expect(401);
      expect(await prisma.milestone.count()).toBe(0);
    });

    it('name rỗng hoặc quá 160 ký tự, description quá 10000, deadlineAt thiếu múi giờ trả 400', async () => {
      const { manager, contentTeam } = await setup();
      const post = (body: object) =>
        api(app, manager).post(`/teams/${contentTeam}/milestones`).send(body);
      const deadlineAt = '2026-12-20T10:00:00Z';
      const blank = await post({ name: '   ', deadlineAt }).expect(400);
      expect(blank.body.error.details.fields.name).toBeDefined();
      await post({ name: 'a'.repeat(161), deadlineAt }).expect(400);
      await post({ name: '😀'.repeat(160), deadlineAt }).expect(201);
      await post({
        name: 'x',
        description: 'd'.repeat(10001),
        deadlineAt,
      }).expect(400);
      const noZone = await post({
        name: 'x',
        deadlineAt: '2026-12-20T10:00:00',
      }).expect(400);
      expect(noZone.body.error.details.fields.deadlineAt).toBeDefined();
      await post({ name: 'x', deadlineAt, status: 'COMPLETED' }).expect(400);
    });
  });

  describe('GET /teams/{teamId}/milestones', () => {
    it('Manager và Member của team xem được, sắp theo deadline; đếm task và suy ra READY; người ngoài team 404', async () => {
      const { manager, member, designer, contentTeam } = await setup();
      const late = await createMilestone(manager, contentTeam, {
        name: 'Muộn',
        deadlineAt: '2026-12-30T10:00:00Z',
      });
      const early = await createMilestone(manager, contentTeam, {
        name: 'Sớm',
        deadlineAt: '2026-12-10T10:00:00Z',
      });
      const empty = await createMilestone(manager, contentTeam, {
        name: 'Trống',
        deadlineAt: '2026-12-20T10:00:00Z',
      });
      const doneTask = await createTask(manager, contentTeam, early.id);
      await markDone(doneTask);
      await createTask(manager, contentTeam, late.id);
      await markDone(await createTask(manager, contentTeam, late.id));

      const list = await api(app, member)
        .get(`/teams/${contentTeam}/milestones`)
        .expect(200);
      expect(list.body).toMatchObject({ page: 1, pageSize: 20, total: 3 });
      expect(
        list.body.items.map(
          (item: { id: string; status: string; doneTaskCount: number; totalTaskCount: number }) => [
            item.id,
            item.status,
            item.doneTaskCount,
            item.totalTaskCount,
          ],
        ),
      ).toEqual([
        [early.id, 'READY', 1, 1],
        [empty.id, 'OPEN', 0, 0],
        [late.id, 'OPEN', 1, 2],
      ]);

      const paged = await api(app, manager)
        .get(`/teams/${contentTeam}/milestones?page=2&pageSize=2`)
        .expect(200);
      expect(paged.body.items.map((item: { id: string }) => item.id)).toEqual([
        late.id,
      ]);
      await api(app, designer)
        .get(`/teams/${contentTeam}/milestones`)
        .expect(404);
      await api(app, manager)
        .get(`/teams/${contentTeam}/milestones?pageSize=101`)
        .expect(400);
    });
  });

  describe('PATCH /milestones/{milestoneId}', () => {
    it('sửa thật tăng version 1 và ghi audit; thiếu description giữ nguyên, chuỗi rỗng xóa; no-op giữ version', async () => {
      const { manager, contentTeam } = await setup();
      const milestone = await createMilestone(manager, contentTeam, {
        description: 'Mô tả',
      });
      const patch = (body: object) =>
        api(app, manager).patch(`/milestones/${milestone.id}`).send(body);

      const renamed = await patch({
        expectedVersion: 1,
        name: 'Ra mắt v2',
        deadlineAt: '2026-12-20T10:00:00Z',
      }).expect(200);
      expect(renamed.body).toMatchObject({
        name: 'Ra mắt v2',
        description: 'Mô tả',
        version: 2,
      });

      const noop = await patch({
        expectedVersion: 2,
        name: ' Ra mắt v2 ',
        description: 'Mô tả',
        deadlineAt: '2026-12-20T17:00:00+07:00',
      }).expect(200);
      expect(noop.body.version).toBe(2);

      const cleared = await patch({
        expectedVersion: 2,
        name: 'Ra mắt v2',
        description: '',
        deadlineAt: '2026-12-21T10:00:00Z',
      }).expect(200);
      expect(cleared.body).toMatchObject({
        description: null,
        deadlineAt: '2026-12-21T10:00:00.000Z',
        version: 3,
      });

      const audit = await prisma.auditLog.findMany({
        where: { objectId: milestone.id, action: 'MILESTONE_UPDATED' },
        orderBy: { createdAt: 'asc' },
        select: { beforeValue: true, afterValue: true },
      });
      expect(audit).toHaveLength(2);
      expect(audit[1]).toEqual({
        beforeValue: {
          description: 'Mô tả',
          deadlineAt: '2026-12-20T10:00:00.000Z',
          version: 2,
        },
        afterValue: {
          description: null,
          deadlineAt: '2026-12-21T10:00:00.000Z',
          version: 3,
        },
      });
    });

    it('thiếu expectedVersion 400; version cũ 409 kể cả payload giống hiện tại; Member 403; ngoài team 404', async () => {
      const { manager, member, designer, contentTeam } = await setup();
      const milestone = await createMilestone(manager, contentTeam);
      const body = { name: 'Ra mắt', deadlineAt: '2026-12-20T10:00:00Z' };
      await api(app, manager)
        .patch(`/milestones/${milestone.id}`)
        .send(body)
        .expect(400);
      await api(app, manager)
        .patch(`/milestones/${milestone.id}`)
        .send({ ...body, name: 'Mới', expectedVersion: 1 })
        .expect(200);
      const stale = await api(app, manager)
        .patch(`/milestones/${milestone.id}`)
        .send({ ...body, expectedVersion: 1 })
        .expect(409);
      expect(stale.body.error).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { currentVersion: 2 },
      });
      await api(app, member)
        .patch(`/milestones/${milestone.id}`)
        .send({ ...body, expectedVersion: 2 })
        .expect(403);
      await api(app, designer)
        .patch(`/milestones/${milestone.id}`)
        .send({ ...body, expectedVersion: 2 })
        .expect(404);
      await api(app, manager)
        .patch('/milestones/00000000-0000-4000-8000-000000000000')
        .send({ ...body, expectedVersion: 1 })
        .expect(404);
      await api(app, manager)
        .patch('/milestones/khong-phai-uuid')
        .send({ ...body, expectedVersion: 1 })
        .expect(400);
    });
  });

  describe('POST /milestones/{milestoneId}/confirm-completion', () => {
    it('chỉ xác nhận khi READY; ghi confirmedAt/By; COMPLETED không sửa được', async () => {
      const { manager, member, contentTeam } = await setup();
      const milestone = await createMilestone(manager, contentTeam);
      const confirm = (expectedVersion: number, actor = manager) =>
        api(app, actor)
          .post(`/milestones/${milestone.id}/confirm-completion`)
          .send({ expectedVersion });

      const noTask = await confirm(1).expect(422);
      expect(noTask.body.error).toMatchObject({
        code: 'INVALID_STATE_TRANSITION',
        details: { currentStatus: 'OPEN', totalTaskCount: 0 },
      });
      const first = await createTask(manager, contentTeam, milestone.id);
      const second = await createTask(manager, contentTeam, milestone.id);
      await markDone(first);
      await confirm(1).expect(422);
      await markDone(second);

      await confirm(1, member).expect(403);
      await confirm(5).expect(409);
      const done = await confirm(1).expect(200);
      expect(done.body).toMatchObject({
        status: 'COMPLETED',
        doneTaskCount: 2,
        totalTaskCount: 2,
        confirmedByUserId: manager.id,
        version: 2,
      });
      expect(Date.parse(done.body.confirmedAt)).not.toBeNaN();

      const again = await confirm(2).expect(422);
      expect(again.body.error.details.currentStatus).toBe('COMPLETED');
      await api(app, manager)
        .patch(`/milestones/${milestone.id}`)
        .send({
          expectedVersion: 2,
          name: 'Đổi tên',
          deadlineAt: '2026-12-20T10:00:00Z',
        })
        .expect(422);

      expect(await auditActions(prisma, milestone.id)).toEqual([
        'MILESTONE_CREATED',
        'MILESTONE_COMPLETED',
      ]);
    });
  });

  describe('M-05: tập task của milestone COMPLETED không đổi được', () => {
    async function completedMilestone(manager: TestUser, teamId: string) {
      const milestone = await createMilestone(manager, teamId);
      const taskId = await createTask(manager, teamId, milestone.id);
      await markDone(taskId);
      await api(app, manager)
        .post(`/milestones/${milestone.id}/confirm-completion`)
        .send({ expectedVersion: 1 })
        .expect(200);
      return { milestoneId: milestone.id, taskId };
    }

    it('tạo task vào milestone COMPLETED hoặc chuyển task vào đó trả 422, không ghi gì', async () => {
      const { manager, contentTeam } = await setup();
      const { milestoneId } = await completedMilestone(manager, contentTeam);
      const open = await createMilestone(manager, contentTeam, { name: 'Mở' });
      const taskCount = await prisma.task.count();

      const created = await api(app, manager)
        .post('/tasks')
        .send({
          teamId: contentTeam,
          title: 'Thêm vào',
          accountableUserId: manager.id,
          priority: 'MEDIUM',
          deadlineAt: '2026-12-15T10:00:00Z',
          deadlineType: 'FLEXIBLE',
          requiredPeople: 1,
          assignmentMode: 'DIRECT',
          milestoneId,
        })
        .expect(422);
      expect(created.body.error).toMatchObject({
        code: 'INVALID_STATE_TRANSITION',
        details: { milestoneId, milestoneStatus: 'COMPLETED' },
      });
      expect(await prisma.task.count()).toBe(taskCount);

      const other = await createTask(manager, contentTeam, open.id);
      await api(app, manager)
        .patch(`/tasks/${other}`)
        .send({ expectedVersion: 1, milestoneId })
        .expect(422);
      const unchanged = await api(app, manager)
        .get(`/tasks/${other}`)
        .expect(200);
      expect(unchanged.body).toMatchObject({
        milestoneId: open.id,
        version: 1,
      });
      expect(await auditActions(prisma, other)).toEqual(['TASK_CREATED']);
    });

    it('gỡ task khỏi milestone COMPLETED trả 422; gửi lại đúng milestone đang có là no-op', async () => {
      const { manager, contentTeam } = await setup();
      const { milestoneId, taskId } = await completedMilestone(
        manager,
        contentTeam,
      );
      // Chưa có API mở lại task: đưa về TO_DO trong DB để mô phỏng task không còn DONE.
      await prisma.task.update({
        where: { id: taskId },
        data: { status: 'TO_DO', progress: 0, completedAt: null },
      });
      const removed = await api(app, manager)
        .patch(`/tasks/${taskId}`)
        .send({ expectedVersion: 1, milestoneId: null })
        .expect(422);
      expect(removed.body.error.details).toEqual({
        milestoneId,
        milestoneStatus: 'COMPLETED',
      });
      const same = await api(app, manager)
        .patch(`/tasks/${taskId}`)
        .send({ expectedVersion: 1, milestoneId })
        .expect(200);
      expect(same.body).toMatchObject({ milestoneId, version: 1 });
    });

    it('milestoneId viết hoa được coi là cùng id: tạo được, gửi lại là no-op, guard COMPLETED vẫn chặn', async () => {
      const { manager, contentTeam } = await setup();
      const open = await createMilestone(manager, contentTeam, { name: 'Mở' });
      const upper = open.id.toUpperCase();
      const created = await api(app, manager)
        .post('/tasks')
        .send({
          teamId: contentTeam,
          title: 'Chữ hoa',
          accountableUserId: manager.id,
          priority: 'MEDIUM',
          deadlineAt: '2026-12-15T10:00:00Z',
          deadlineType: 'FLEXIBLE',
          requiredPeople: 1,
          assignmentMode: 'DIRECT',
          milestoneId: upper,
        })
        .expect(201);
      expect(created.body.milestoneId).toBe(open.id);

      const same = await api(app, manager)
        .patch(`/tasks/${created.body.id}`)
        .send({ expectedVersion: 1, milestoneId: upper })
        .expect(200);
      expect(same.body).toMatchObject({ milestoneId: open.id, version: 1 });
      expect(await auditActions(prisma, created.body.id)).toEqual([
        'TASK_CREATED',
      ]);

      const { milestoneId } = await completedMilestone(manager, contentTeam);
      const blocked = await api(app, manager)
        .patch(`/tasks/${created.body.id}`)
        .send({ expectedVersion: 1, milestoneId: milestoneId.toUpperCase() })
        .expect(422);
      expect(blocked.body.error.details).toEqual({
        milestoneId,
        milestoneStatus: 'COMPLETED',
      });
    });

    it('xác nhận và gán task chạy đồng thời: không bao giờ cả hai cùng thành công', async () => {
      const { manager, contentTeam } = await setup();
      for (let round = 0; round < 5; round += 1) {
        const milestone = await createMilestone(manager, contentTeam, {
          name: `Vòng ${round}`,
        });
        await markDone(await createTask(manager, contentTeam, milestone.id));
        const [confirm, create] = await Promise.all([
          api(app, manager)
            .post(`/milestones/${milestone.id}/confirm-completion`)
            .send({ expectedVersion: 1 }),
          api(app, manager)
            .post('/tasks')
            .send({
              teamId: contentTeam,
              title: 'Chen vào',
              accountableUserId: manager.id,
              priority: 'MEDIUM',
              deadlineAt: '2026-12-15T10:00:00Z',
              deadlineType: 'FLEXIBLE',
              requiredPeople: 1,
              assignmentMode: 'DIRECT',
              milestoneId: milestone.id,
            }),
        ]);
        expect([confirm.status, create.status]).toEqual(
          confirm.status === 200 ? [200, 422] : [422, 201],
        );
        const stored = await prisma.milestone.findUniqueOrThrow({
          where: { id: milestone.id },
          select: { status: true, _count: { select: { tasks: true } } },
        });
        expect(stored).toEqual(
          confirm.status === 200
            ? { status: 'COMPLETED', _count: { tasks: 1 } }
            : { status: 'OPEN', _count: { tasks: 2 } },
        );
      }
    });
  });

  describe('Task gán milestone qua API (C34-04.6)', () => {
    it('milestone cùng team gán được; khác team 422 MILESTONE_TEAM_MISMATCH; không tồn tại 400', async () => {
      const { manager, contentTeam, designTeam } = await setup();
      const design = await createMilestone(manager, designTeam);
      const content = await createMilestone(manager, contentTeam);
      await createTask(manager, contentTeam, content.id);
      const body = {
        teamId: contentTeam,
        title: 'Viết bài',
        accountableUserId: manager.id,
        priority: 'MEDIUM',
        deadlineAt: '2026-12-15T10:00:00Z',
        deadlineType: 'FLEXIBLE',
        requiredPeople: 1,
        assignmentMode: 'DIRECT',
      };
      const mismatch = await api(app, manager)
        .post('/tasks')
        .send({ ...body, milestoneId: design.id })
        .expect(422);
      expect(mismatch.body.error.code).toBe('MILESTONE_TEAM_MISMATCH');
      await api(app, manager)
        .post('/tasks')
        .send({ ...body, milestoneId: '00000000-0000-4000-8000-000000000000' })
        .expect(400);
    });
  });
});
