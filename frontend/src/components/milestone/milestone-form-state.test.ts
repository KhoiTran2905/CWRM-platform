import assert from "node:assert/strict";
import test from "node:test";
import type { Milestone } from "@/lib/milestone/contract";
import {
  toDateTimeLocalVn,
  toIsoFromDateTimeLocal,
} from "@/components/task/task-format";
import {
  buildMilestoneCreatePayload,
  buildMilestonePatchPayload,
  createMilestoneFormInitialValues,
  milestoneFormSyncKey,
} from "./milestone-form-state";

const baseMilestone: Milestone = {
  id: "milestone-1",
  teamId: "team-1",
  name: "Milestone Q4",
  description: "Mô tả ban đầu",
  deadlineAt: "2026-12-31T16:30:00.000Z",
  status: "OPEN",
  doneTaskCount: 2,
  totalTaskCount: 5,
  confirmedAt: null,
  confirmedByUserId: null,
  version: 3,
};

test("milestoneFormSyncKey: new:0 khi chưa có snapshot, id:version khi có", () => {
  assert.equal(milestoneFormSyncKey(), "new:0");
  assert.equal(milestoneFormSyncKey(null), "new:0");
  assert.equal(milestoneFormSyncKey(baseMilestone), "milestone-1:3");
  assert.equal(
    milestoneFormSyncKey({ ...baseMilestone, version: 4 }),
    "milestone-1:4",
  );
});

test("createMilestoneFormInitialValues: lấy đúng snapshot và GMT+7", () => {
  const initial = createMilestoneFormInitialValues(baseMilestone);
  assert.equal(initial.syncKey, "milestone-1:3");
  assert.equal(initial.version, 3);
  assert.equal(initial.name, "Milestone Q4");
  assert.equal(initial.description, "Mô tả ban đầu");
  assert.equal(initial.initialDescription, "Mô tả ban đầu");
  assert.equal(initial.deadlineLocal, "2026-12-31T23:30");
  assert.equal(initial.initialDeadlineIso, "2026-12-31T16:30:00.000Z");

  const fresh = createMilestoneFormInitialValues();
  assert.equal(fresh.syncKey, "new:0");
  assert.equal(fresh.version, 0);
  assert.equal(fresh.name, "");
  assert.equal(fresh.description, "");
  assert.equal(fresh.deadlineLocal, "");
});

test("GMT+7 <-> UTC round-trip qua ranh giới ngày và năm", () => {
  assert.equal(
    toIsoFromDateTimeLocal("2026-12-31T23:30"),
    "2026-12-31T16:30:00.000Z",
  );
  assert.equal(
    toDateTimeLocalVn("2026-12-31T16:30:00.000Z"),
    "2026-12-31T23:30",
  );

  assert.equal(
    toIsoFromDateTimeLocal("2027-01-01T01:15"),
    "2026-12-31T18:15:00.000Z",
  );
  assert.equal(
    toDateTimeLocalVn("2026-12-31T18:15:00.000Z"),
    "2027-01-01T01:15",
  );

  const initial = createMilestoneFormInitialValues({
    ...baseMilestone,
    deadlineAt: "2027-01-01T18:15:00.000Z",
  });
  assert.equal(initial.deadlineLocal, "2027-01-02T01:15");
  assert.equal(
    toIsoFromDateTimeLocal(initial.deadlineLocal),
    "2027-01-01T18:15:00.000Z",
  );
});

test("buildMilestoneCreatePayload: trim tên, giữ nguyên mô tả, đổi hạn sang UTC", () => {
  const result = buildMilestoneCreatePayload({
    name: "  Milestone A  ",
    description: "  Dòng 1\nDòng 2  ",
    deadlineLocal: "2026-12-31T23:30",
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.input.name, "Milestone A");
  assert.equal(result.input.description, "  Dòng 1\nDòng 2  ");
  assert.equal(result.input.deadlineAt, "2026-12-31T16:30:00.000Z");
});

test("buildMilestoneCreatePayload: mô tả rỗng bị bỏ, khoảng trắng vẫn được giữ", () => {
  const empty = buildMilestoneCreatePayload({
    name: "Milestone A",
    description: "",
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(empty.ok, true);
  if (empty.ok) {
    assert.equal("description" in empty.input, false);
  }

  const spaces = buildMilestoneCreatePayload({
    name: "Milestone A",
    description: "   ",
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(spaces.ok, true);
  if (spaces.ok) {
    assert.equal(spaces.input.description, "   ");
  }
});

test("buildMilestoneCreatePayload: validate giới hạn tên và mô tả", () => {
  const onlySpaces = buildMilestoneCreatePayload({
    name: "   ",
    description: "",
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(onlySpaces.ok, false);
  if (!onlySpaces.ok) {
    assert.ok(onlySpaces.fields.name?.[0]);
  }

  const name160 = buildMilestoneCreatePayload({
    name: "a".repeat(160),
    description: "",
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(name160.ok, true);

  const name161 = buildMilestoneCreatePayload({
    name: "a".repeat(161),
    description: "",
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(name161.ok, false);

  const descriptionMax = buildMilestoneCreatePayload({
    name: "Milestone A",
    description: "😀".repeat(10000),
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(descriptionMax.ok, true);

  const descriptionTooLong = buildMilestoneCreatePayload({
    name: "Milestone A",
    description: "😀".repeat(10001),
    deadlineLocal: "2026-12-31T23:30",
  });
  assert.equal(descriptionTooLong.ok, false);
  if (!descriptionTooLong.ok) {
    assert.ok(descriptionTooLong.fields.description?.[0]);
  }

  const missingDeadline = buildMilestoneCreatePayload({
    name: "Milestone A",
    description: "",
    deadlineLocal: "",
  });
  assert.equal(missingDeadline.ok, false);
  if (!missingDeadline.ok) {
    assert.ok(missingDeadline.fields.deadlineAt?.[0]);
  }
});

test("buildMilestonePatchPayload: bỏ description khi không đổi", () => {
  const result = buildMilestonePatchPayload({
    name: "Milestone Q4",
    description: "Mô tả ban đầu",
    initialDescription: "Mô tả ban đầu",
    deadlineLocal: "2026-12-31T23:30",
    version: 3,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal("description" in result.input, false);
  assert.equal(result.input.expectedVersion, 3);
  assert.equal(result.input.deadlineAt, "2026-12-31T16:30:00.000Z");
});

test("buildMilestonePatchPayload: gửi nguyên văn khi đổi, gửi chuỗi rỗng khi xóa", () => {
  const changed = buildMilestonePatchPayload({
    name: "Milestone Q4",
    description: "  Mô tả mới\n",
    initialDescription: "Mô tả ban đầu",
    deadlineLocal: "2026-12-31T23:30",
    version: 3,
  });
  assert.equal(changed.ok, true);
  if (changed.ok) {
    assert.equal(changed.input.description, "  Mô tả mới\n");
  }

  const cleared = buildMilestonePatchPayload({
    name: "Milestone Q4",
    description: "",
    initialDescription: "Mô tả ban đầu",
    deadlineLocal: "2026-12-31T23:30",
    version: 3,
  });
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(cleared.input.description, "");
  }
});

test("buildMilestonePatchPayload: validate phiên bản và trường bắt buộc", () => {
  const invalidVersion = buildMilestonePatchPayload({
    name: "Milestone Q4",
    description: "Mô tả ban đầu",
    initialDescription: "Mô tả ban đầu",
    deadlineLocal: "2026-12-31T23:30",
    version: 0,
  });
  assert.equal(invalidVersion.ok, false);
  if (!invalidVersion.ok) {
    assert.ok(invalidVersion.fields.expectedVersion?.[0]);
  }

  const invalidName = buildMilestonePatchPayload({
    name: "  ",
    description: "Mô tả ban đầu",
    initialDescription: "Mô tả ban đầu",
    deadlineLocal: "2026-12-31T23:30",
    version: 3,
  });
  assert.equal(invalidName.ok, false);

  const tooLongDescription = buildMilestonePatchPayload({
    name: "Milestone Q4",
    description: "😀".repeat(10001),
    initialDescription: "Mô tả ban đầu",
    deadlineLocal: "2026-12-31T23:30",
    version: 3,
  });
  assert.equal(tooLongDescription.ok, false);
});

test("45-F01: sửa tên/mô tả không đổi deadline thì giữ nguyên giây và millisecond ban đầu", () => {
  const initialIso = "2030-01-01T10:15:37.123Z";
  const initial = createMilestoneFormInitialValues({
    id: "11111111-1111-4111-8111-111111111111",
    teamId: "22222222-2222-4222-8222-222222222222",
    name: "Mốc ban đầu",
    description: "Mô tả",
    deadlineAt: initialIso,
    status: "OPEN",
    doneTaskCount: 0,
    totalTaskCount: 0,
    confirmedAt: null,
    confirmedByUserId: null,
    version: 1,
  });

  const renameOnly = buildMilestonePatchPayload({
    name: "Mốc đã đổi tên",
    description: initial.description,
    deadlineLocal: initial.deadlineLocal,
    version: initial.version,
    initialDescription: initial.initialDescription,
    initialDeadlineLocal: initial.deadlineLocal,
    initialDeadlineIso: initial.initialDeadlineIso,
  });
  assert.equal(renameOnly.ok, true);
  if (renameOnly.ok) {
    assert.equal(renameOnly.input.deadlineAt, initialIso);
    assert.equal(renameOnly.input.description, undefined);
  }
});
