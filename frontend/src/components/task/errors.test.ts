import assert from "node:assert/strict";
import test from "node:test";
import { TaskApiError } from "@/lib/task/errors";
import { toTaskErrorInfo } from "./errors";

function effortError(details: Record<string, unknown>) {
  return new TaskApiError(
    422,
    "EFFORT_ALLOCATION_EXCEEDED",
    "Effort ước tính của task không được nhỏ hơn tổng effort đã phân bổ cho các R.",
    details,
  );
}

test("C58: PATCH Task giảm estimate dưới tổng allocation gắn lỗi vào ô ước lượng", () => {
  const info = toTaskErrorInfo(
    effortError({ taskEffortEstimateHours: 4, allocatedHours: 6 }),
  );
  assert.equal(info.status, 422);
  assert.equal(info.code, "EFFORT_ALLOCATION_EXCEEDED");
  const message = info.fields.effortEstimateHours?.[0];
  assert.ok(message, "phải có lỗi tại ô effortEstimateHours");
  assert.match(message, /4/);
  assert.match(message, /6/);
  assert.match(message, /tăng ước lượng|giảm phân bổ/);
  // Dữ liệu người dùng nhập vẫn nằm trong form; lỗi chỉ bổ sung thông báo.
  assert.equal(info.currentVersion, undefined);
});

test("C58: bỏ estimate khi còn allocation dương báo rõ không thể bỏ trống", () => {
  const info = toTaskErrorInfo(
    effortError({ taskEffortEstimateHours: null, allocatedHours: 6 }),
  );
  const message = info.fields.effortEstimateHours?.[0];
  assert.ok(message);
  assert.match(message, /Không thể bỏ ước lượng/);
  assert.match(message, /6/);
});

test("C58: PATCH Assignment tính tổng allocation từ phần của người khác và yêu cầu mới", () => {
  const info = toTaskErrorInfo(
    effortError({
      taskEffortEstimateHours: 8,
      allocatedToOthersHours: 5,
      requestedHours: 4,
    }),
  );
  const message = info.fields.effortEstimateHours?.[0];
  assert.ok(message);
  assert.match(message, /9/);
  assert.match(message, /8/);
});

test("C58: lỗi 422 khác và phản hồi đã có field error không bị ghi đè", () => {
  const unrelated = toTaskErrorInfo(
    new TaskApiError(422, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", {}),
  );
  assert.equal(unrelated.fields.effortEstimateHours, undefined);

  const explicit = toTaskErrorInfo(
    effortError({
      taskEffortEstimateHours: 4,
      allocatedHours: 6,
      fields: { effortEstimateHours: ["Thông báo từ backend."] },
    }),
  );
  assert.deepEqual(explicit.fields.effortEstimateHours, ["Thông báo từ backend."]);
});

import { resolveCatalogLabels } from "./task-format";

test("resolveCatalogLabels maps Role/Skill IDs to names and never falls back to raw IDs", () => {
  const roles = [
    { id: "11111111-1111-4111-8111-111111111111", name: "Content Writer" },
    { id: "22222222-2222-4222-8222-222222222222", name: "Designer" },
  ];
  assert.deepEqual(
    resolveCatalogLabels(
      ["11111111-1111-4111-8111-111111111111".toUpperCase()],
      roles,
      { failed: false, truncated: false },
    ),
    { names: ["Content Writer"], missingCount: 0, incomplete: false },
  );
  assert.deepEqual(
    resolveCatalogLabels(["11111111-1111-4111-8111-111111111111"], [], { failed: true, truncated: false }),
    { names: [], missingCount: 1, incomplete: true },
  );
  const missing = resolveCatalogLabels(
    ["11111111-1111-4111-8111-111111111111", "99999999-9999-4999-8999-999999999999"],
    roles,
    { failed: false, truncated: false },
  );
  assert.deepEqual(missing, { names: ["Content Writer"], missingCount: 1, incomplete: true });
  assert.equal(JSON.stringify(missing).includes("99999999"), false);
});
