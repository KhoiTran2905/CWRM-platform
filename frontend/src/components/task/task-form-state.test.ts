import assert from "node:assert/strict";
import test from "node:test";
import type { TaskFormOptions } from "@/lib/task/types";
import {
  formatDateTimeVn,
  toDateTimeLocalVn,
  toIsoFromDateTimeLocal,
} from "./task-format";
import {
  createTaskFormInitialValues,
  taskFormSyncKey,
  unlistedSelectedIds,
  type TaskFormSource,
} from "./task-form-state";

const emptyOptions: TaskFormOptions = {
  teams: [],
  accountableUsers: [],
  roles: [],
  skills: [],
};

const baseTask: TaskFormSource = {
  id: "task-36",
  version: 1,
  title: "PM Test Task 36",
  description: "Mô tả ban đầu",
  teamId: "team-1",
  accountableUserId: "user-1",
  priority: "MEDIUM",
  deadlineAt: "2026-12-10T08:00:00.000Z",
  deadlineType: "FLEXIBLE",
  assignmentMode: "DIRECT",
  effortEstimateHours: 6,
  requiredPeople: 1,
  requiredRoleIds: ["role-1"],
  requiredSkillIds: ["skill-1"],
};

test("FE36-05: mở lại form sau save (không F5) phải khởi tạo từ snapshot mới nhất", () => {
  const beforeSave = createTaskFormInitialValues(baseTask, emptyOptions);
  assert.equal(beforeSave.title, "PM Test Task 36");
  assert.equal(beforeSave.effort, "6");

  const afterSave: TaskFormSource = {
    ...baseTask,
    version: 2,
    title: "PM Test Task 36 - Final",
    effortEstimateHours: 10,
  };
  const reopened = createTaskFormInitialValues(afterSave, emptyOptions);
  const reopenedKey = taskFormSyncKey(afterSave);

  // Key đổi khi version đổi -> React remount phần thân form, không tái dùng
  // useState cũ từ lần mở trước.
  assert.notEqual(taskFormSyncKey(baseTask), reopenedKey);

  // Các trường vừa sửa lấy dữ liệu mới.
  assert.equal(reopened.title, "PM Test Task 36 - Final");
  assert.equal(reopened.effort, "10");
  assert.equal(reopened.version, 2);

  // Các trường không chỉnh vẫn giữ đúng giá trị của snapshot mới, không bị
  // kéo về giá trị trước khi lưu.
  assert.equal(reopened.priority, "MEDIUM");
  assert.equal(reopened.deadlineIso, baseTask.deadlineAt);
  assert.equal(reopened.deadlineType, "FLEXIBLE");
  assert.deepEqual(reopened.roleIds, ["role-1"]);
  assert.deepEqual(reopened.skillIds, ["skill-1"]);
  assert.equal(reopened.description, "Mô tả ban đầu");

  // Và khác biệt rõ ràng so với lần khởi tạo trước đó (đây chính là lỗi cũ).
  assert.notDeepEqual(reopened, beforeSave);
});

test("FE36-05: nhiều lượt edit liên tiếp không F5 — trường không chỉnh không bị ghi đè cũ", () => {
  const afterTitleEffort: TaskFormSource = {
    ...baseTask,
    version: 2,
    title: "PM Test Task 36 - Final",
    effortEstimateHours: 10,
  };
  const afterDeadline: TaskFormSource = {
    ...afterTitleEffort,
    version: 3,
    deadlineAt: "2026-12-20T08:30:00.000Z",
    deadlineType: "FIXED",
  };
  const afterPriorityRolesSkills: TaskFormSource = {
    ...afterDeadline,
    version: 4,
    priority: "HIGH",
    requiredRoleIds: ["role-2"],
    requiredSkillIds: ["skill-2"],
  };

  const snapshots = [baseTask, afterTitleEffort, afterDeadline, afterPriorityRolesSkills];
  const keys = snapshots.map((snapshot) => taskFormSyncKey(snapshot));
  assert.equal(new Set(keys).size, snapshots.length);

  const latest = createTaskFormInitialValues(afterPriorityRolesSkills, emptyOptions);
  assert.equal(latest.version, 4);
  assert.equal(latest.title, "PM Test Task 36 - Final");
  assert.equal(latest.effort, "10");
  assert.equal(latest.priority, "HIGH");
  assert.equal(latest.deadlineIso, "2026-12-20T08:30:00.000Z");
  assert.equal(latest.deadlineType, "FIXED");
  assert.deepEqual(latest.roleIds, ["role-2"]);
  assert.deepEqual(latest.skillIds, ["skill-2"]);
});

test("FE36-05: cùng version thì key ổn định để không xóa bản nhập đang dở", () => {
  const first = createTaskFormInitialValues(baseTask, emptyOptions);
  const rerender = createTaskFormInitialValues({ ...baseTask }, emptyOptions);

  assert.equal(taskFormSyncKey(baseTask), taskFormSyncKey({ ...baseTask }));
  assert.deepEqual(first, rerender);
});

test("FE36-05: effort null/undefined được biểu diễn là chuỗi rỗng, không phải 'null'", () => {
  assert.equal(
    createTaskFormInitialValues({ ...baseTask, effortEstimateHours: null }, emptyOptions)
      .effort,
    "",
  );
  assert.equal(
    createTaskFormInitialValues(
      { ...baseTask, effortEstimateHours: undefined },
      emptyOptions,
    ).effort,
    "",
  );
});

test("FE36-05: chế độ tạo mới dùng giá trị mặc định và fallback team/accountable", () => {
  const options: TaskFormOptions = {
    teams: [{ id: "team-x", name: "Team X" }],
    accountableUsers: [
      { teamId: "team-x", userId: "user-x", displayName: "Manager X" },
    ],
    roles: [],
    skills: [],
  };

  const created = createTaskFormInitialValues(undefined, options);
  assert.equal(created.syncKey, "new:0");
  assert.equal(created.version, 0);
  assert.equal(created.title, "");
  assert.equal(created.effort, "");
  assert.equal(created.priority, "MEDIUM");
  assert.equal(created.deadlineType, "FLEXIBLE");
  assert.equal(created.assignmentMode, "DIRECT");
  assert.equal(created.requiredPeople, "1");
  assert.deepEqual(created.roleIds, []);
  assert.deepEqual(created.skillIds, []);
  assert.equal(created.teamId, "team-x");
  assert.equal(created.accountableUserId, "user-x");
});

test("FE36-01: bảo toàn role/skill đã lưu khi danh mục lỗi tải hoặc thiếu mục", () => {
  const initial = createTaskFormInitialValues(
    {
      ...baseTask,
      requiredRoleIds: ["role-1", "role-hidden"],
      requiredSkillIds: ["skill-1", "skill-hidden"],
    },
    emptyOptions,
  );

  // Khi danh mục lỗi (rỗng), toàn bộ ID đã lưu phải được giữ lại để render hidden input.
  assert.deepEqual(unlistedSelectedIds(initial.roleIds, []), ["role-1", "role-hidden"]);
  assert.deepEqual(unlistedSelectedIds(initial.skillIds, []), ["skill-1", "skill-hidden"]);

  // Khi danh mục chỉ tải được một phần, chỉ những ID vắng mặt mới cần hidden input bổ sung.
  assert.deepEqual(
    unlistedSelectedIds(initial.roleIds, [{ id: "role-1" }]),
    ["role-hidden"],
  );
  assert.deepEqual(
    unlistedSelectedIds(initial.skillIds, [{ id: "skill-1" }]),
    ["skill-hidden"],
  );
});

test("CWRM-36: hiển thị và chuyển đổi hạn theo Asia/Ho_Chi_Minh qua ranh giới ngày/tháng/năm", () => {
  const utcCrossYear = "2026-12-31T20:30:00.000Z";
  assert.equal(toDateTimeLocalVn(utcCrossYear), "2027-01-01T03:30");
  assert.equal(toIsoFromDateTimeLocal("2027-01-01T03:30"), utcCrossYear);
  assert.equal(formatDateTimeVn(utcCrossYear), "03:30 01/01/2027 (GMT+7)");

  // Khi không sửa deadline ở form edit, initialDeadlineIso giữ nguyên instant gốc.
  const initial = createTaskFormInitialValues(
    { ...baseTask, deadlineAt: utcCrossYear },
    emptyOptions,
  );
  assert.equal(initial.deadlineLocal, "2027-01-01T03:30");
  assert.equal(initial.initialDeadlineIso, utcCrossYear);
});
