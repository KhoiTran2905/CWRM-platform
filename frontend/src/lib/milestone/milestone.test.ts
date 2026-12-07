import assert from "node:assert/strict";
import test from "node:test";
import {
  MILESTONE_DESCRIPTION_MAX,
  MILESTONE_NAME_MAX,
  MILESTONE_NAME_MIN,
  MILESTONE_STATUSES,
  type Milestone,
} from "./contract";
import {
  isRfc3339DateTime,
  parseMilestoneListQuery,
  validateMilestoneConfirmInput,
  validateMilestoneCreateInput,
  validateMilestonePatchInput,
} from "./validation";
import { collectAllMilestones } from "./server";
import { TaskApiError, toMilestoneErrorInfo } from "./errors";
import {
  confirmMilestoneCompletion,
  createMilestone,
  listMilestones,
  updateMilestone,
} from "./client";

const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";
const VALID_UUID_2 = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const VALID_DATE = "2026-12-01T10:00:00Z";

function milestone(index: number): Milestone {
  return {
    id: `m-${index}`,
    teamId: VALID_UUID,
    name: `Milestone ${index}`,
    description: null,
    deadlineAt: VALID_DATE,
    status: "OPEN",
    doneTaskCount: 0,
    totalTaskCount: 0,
    confirmedAt: null,
    confirmedByUserId: null,
    version: 1,
  };
}

test("contract: hằng số trạng thái và giới hạn trường milestone", () => {
  assert.deepEqual([...MILESTONE_STATUSES], ["OPEN", "READY", "COMPLETED"]);
  assert.equal(MILESTONE_NAME_MIN, 1);
  assert.equal(MILESTONE_NAME_MAX, 160);
  assert.equal(MILESTONE_DESCRIPTION_MAX, 10000);
});

test("validation: name được trim và giới hạn 160 code point", () => {
  const trimmed = validateMilestoneCreateInput({
    name: "  Sprint 1  ",
    deadlineAt: VALID_DATE,
  });
  assert.equal(trimmed.ok, true);
  if (trimmed.ok) assert.equal(trimmed.value.name, "Sprint 1");

  const onlyWhitespace = validateMilestoneCreateInput({
    name: "   ",
    deadlineAt: VALID_DATE,
  });
  assert.equal(onlyWhitespace.ok, false);
  if (!onlyWhitespace.ok) assert(onlyWhitespace.fields.name);

  // 160 emoji = 160 code point (320 UTF-16 units) vẫn hợp lệ.
  const maxName = "😀".repeat(MILESTONE_NAME_MAX);
  const max = validateMilestoneCreateInput({
    name: maxName,
    deadlineAt: VALID_DATE,
  });
  assert.equal(max.ok, true);
  if (max.ok) assert.equal(Array.from(max.value.name).length, 160);

  const tooLong = validateMilestoneCreateInput({
    name: "😀".repeat(MILESTONE_NAME_MAX + 1),
    deadlineAt: VALID_DATE,
  });
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert(tooLong.fields.name);
});

test("validation: description không bị trim, giới hạn 10000 và chuỗi rỗng xóa khi patch", () => {
  const create = validateMilestoneCreateInput({
    name: "Milestone",
    description: "  giữ nguyên khoảng trắng  ",
    deadlineAt: VALID_DATE,
  });
  assert.equal(create.ok, true);
  if (create.ok) {
    assert.equal(create.value.description, "  giữ nguyên khoảng trắng  ");
  }

  const empty = validateMilestoneCreateInput({
    name: "Milestone",
    description: "",
    deadlineAt: VALID_DATE,
  });
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal(empty.value.description, "");

  const max = validateMilestoneCreateInput({
    name: "Milestone",
    description: "😀".repeat(MILESTONE_DESCRIPTION_MAX),
    deadlineAt: VALID_DATE,
  });
  assert.equal(max.ok, true);
  if (max.ok) {
    assert.equal(Array.from(max.value.description ?? "").length, 10000);
  }

  const tooLong = validateMilestoneCreateInput({
    name: "Milestone",
    description: "😀".repeat(MILESTONE_DESCRIPTION_MAX + 1),
    deadlineAt: VALID_DATE,
  });
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert(tooLong.fields.description);

  // Patch: thiếu description => undefined (giữ nguyên); "" => "" (xóa).
  const missing = validateMilestonePatchInput({
    name: "Milestone",
    deadlineAt: VALID_DATE,
    expectedVersion: 1,
  });
  assert.equal(missing.ok, true);
  if (missing.ok) assert.equal("description" in missing.value, false);

  const cleared = validateMilestonePatchInput({
    name: "Milestone",
    description: "",
    deadlineAt: VALID_DATE,
    expectedVersion: 1,
  });
  assert.equal(cleared.ok, true);
  if (cleared.ok) assert.equal(cleared.value.description, "");
});

test("validation: deadlineAt bắt buộc RFC3339 có múi giờ", () => {
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00Z"), true);
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00+07:00"), true);
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00"), false);
  assert.equal(isRfc3339DateTime("2026-12-01"), false);

  const noZone = validateMilestoneCreateInput({
    name: "Milestone",
    deadlineAt: "2026-12-01T10:00:00",
  });
  assert.equal(noZone.ok, false);
  if (!noZone.ok) assert(noZone.fields.deadlineAt);

  const withZone = validateMilestoneCreateInput({
    name: "Milestone",
    deadlineAt: "2026-12-01T10:00:00+07:00",
  });
  assert.equal(withZone.ok, true);
});

test("validation: expectedVersion là số nguyên >= 1 ở patch và confirm", () => {
  const base = { name: "Milestone", deadlineAt: VALID_DATE };
  for (const expectedVersion of [0, -1, 1.5, "1", null, undefined]) {
    const res = validateMilestonePatchInput({ ...base, expectedVersion });
    assert.equal(res.ok, false);
    if (!res.ok) assert(res.fields.expectedVersion);
  }

  const okPatch = validateMilestonePatchInput({
    ...base,
    expectedVersion: 1,
  });
  assert.equal(okPatch.ok, true);
  if (okPatch.ok) assert.equal(okPatch.value.expectedVersion, 1);

  for (const expectedVersion of [0, 2.5, undefined]) {
    const res = validateMilestoneConfirmInput({ expectedVersion });
    assert.equal(res.ok, false);
    if (!res.ok) assert(res.fields.expectedVersion);
  }

  const okConfirm = validateMilestoneConfirmInput({ expectedVersion: 3 });
  assert.equal(okConfirm.ok, true);
  if (okConfirm.ok) assert.equal(okConfirm.value.expectedVersion, 3);
});

test("validation: từ chối trường lạ ở create/patch/confirm", () => {
  const create = validateMilestoneCreateInput({
    name: "Milestone",
    deadlineAt: VALID_DATE,
    status: "OPEN",
  });
  assert.equal(create.ok, false);
  if (!create.ok) assert(create.fields.request);

  const patch = validateMilestonePatchInput({
    name: "Milestone",
    deadlineAt: VALID_DATE,
    expectedVersion: 1,
    extra: true,
  });
  assert.equal(patch.ok, false);
  if (!patch.ok) assert(patch.fields.request);

  const confirm = validateMilestoneConfirmInput({
    expectedVersion: 1,
    status: "COMPLETED",
  });
  assert.equal(confirm.ok, false);
  if (!confirm.ok) assert(confirm.fields.request);
});

test("validation: parseMilestoneListQuery mặc định page=1, pageSize=20 và chặn pageSize>100", () => {
  const defaults = parseMilestoneListQuery(new URLSearchParams());
  assert.equal(defaults.ok, true);
  if (defaults.ok) {
    assert.equal(defaults.value.page, 1);
    assert.equal(defaults.value.pageSize, 20);
  }

  const valid = parseMilestoneListQuery(
    new URLSearchParams({ page: "2", pageSize: "50" }),
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.page, 2);
    assert.equal(valid.value.pageSize, 50);
  }

  const tooLarge = parseMilestoneListQuery(
    new URLSearchParams({ pageSize: "101" }),
  );
  assert.equal(tooLarge.ok, false);
  if (!tooLarge.ok) assert(tooLarge.fields.pageSize);

  const unknown = parseMilestoneListQuery(
    new URLSearchParams({ foo: "bar" }),
  );
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert(unknown.fields.request);
});

test("collectAllMilestones: tải đủ nhiều trang", async () => {
  const all = Array.from({ length: 5 }, (_, index) => milestone(index + 1));
  const seenPages: number[] = [];

  const result = await collectAllMilestones(
    async (page, pageSize) => {
      seenPages.push(page);
      const start = (page - 1) * pageSize;
      return {
        items: all.slice(start, start + pageSize),
        page,
        pageSize,
        total: all.length,
      };
    },
    { pageSize: 2 },
  );

  assert.deepEqual(seenPages, [1, 2, 3]);
  assert.equal(result.failed, false);
  assert.equal(result.truncated, false);
  assert.equal(result.items.length, 5);
  assert.equal(result.items[0]?.id, "m-1");
  assert.equal(result.items[4]?.id, "m-5");
});

test("collectAllMilestones: phát hiện lỗi ở trang 2", async () => {
  const result = await collectAllMilestones(
    async (page, pageSize) => {
      if (page === 2) throw new Error("network down");
      return {
        items: Array.from({ length: pageSize }, (_, index) =>
          milestone(index + 1),
        ),
        page,
        pageSize,
        total: 4,
      };
    },
    { pageSize: 2 },
  );

  assert.equal(result.failed, true);
  assert.equal(result.truncated, false);
  assert.equal(result.items.length, 2);
});

test("collectAllMilestones: phát hiện trang không khớp/thiếu dữ liệu và truncation", async () => {
  const mismatchedPage = await collectAllMilestones(
    async (page, pageSize) => ({
      items: Array.from({ length: pageSize }, (_, index) =>
        milestone(index + 1),
      ),
      page: 1,
      pageSize,
      total: 4,
    }),
    { pageSize: 2 },
  );
  assert.equal(mismatchedPage.failed, true);

  const shortPage = await collectAllMilestones(
    async (page, pageSize) => ({
      items: [milestone(1)],
      page,
      pageSize,
      total: 4,
    }),
    { pageSize: 2 },
  );
  assert.equal(shortPage.failed, true);

  let pageNumber = 0;
  const truncated = await collectAllMilestones(
    async (page, pageSize) => {
      pageNumber = page;
      return {
        items: Array.from({ length: pageSize }, (_, index) =>
          milestone((page - 1) * pageSize + index + 1),
        ),
        page,
        pageSize,
        total: 10,
      };
    },
    { pageSize: 2, maxPages: 2 },
  );
  assert.equal(pageNumber, 2);
  assert.equal(truncated.failed, false);
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.items.length, 4);
});

test("errors: ánh xạ lỗi milestone sang thông điệp tiếng Việt tự nhiên", () => {
  const conflict = toMilestoneErrorInfo(
    new TaskApiError(409, "VERSION_CONFLICT", "raw backend", {
      currentVersion: 2,
    }),
  );
  assert.equal(conflict.status, 409);
  assert.equal(conflict.code, "VERSION_CONFLICT");
  assert.match(conflict.message, /tải lại/i);
  assert.equal(conflict.details?.currentVersion, 2);
  assert.doesNotMatch(conflict.message, /expectedVersion|VERSION_CONFLICT/);

  const invalidState = toMilestoneErrorInfo(
    new TaskApiError(422, "INVALID_STATE_TRANSITION", "raw", {
      fields: { status: ["không hợp lệ"] },
    }),
  );
  assert.match(invalidState.message, /trạng thái/i);
  assert.doesNotMatch(invalidState.message, /INVALID_STATE_TRANSITION/);
  assert.deepEqual(invalidState.fields, { status: ["không hợp lệ"] });

  const forbidden = toMilestoneErrorInfo(
    new TaskApiError(403, "FORBIDDEN", "raw"),
  );
  assert.match(forbidden.message, /quyền/i);

  const notFound = toMilestoneErrorInfo(
    new TaskApiError(404, "NOT_FOUND", "raw"),
  );
  assert.match(notFound.message, /Không tìm thấy/i);

  const validation = toMilestoneErrorInfo(
    new TaskApiError(400, "VALIDATION_ERROR", "raw", {
      fields: { name: ["bắt buộc"] },
    }),
  );
  assert.match(validation.message, /không hợp lệ/i);
  assert.deepEqual(validation.fields, { name: ["bắt buộc"] });

  const unknown = toMilestoneErrorInfo(new Error("boom"));
  assert.equal(unknown.status, 500);
  assert.equal(unknown.code, "INTERNAL_ERROR");
});

test("client: các hàm gọi proxy Next.js đúng đường dẫn, method và payload", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; method?: string; body?: string }[] = [];

  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    return new Response(JSON.stringify(milestone(1)), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await listMilestones(VALID_UUID, { page: 2, pageSize: 10 });
    assert.equal(
      calls[0].url,
      `/api/teams/${VALID_UUID}/milestones?page=2&pageSize=10`,
    );

    await createMilestone(VALID_UUID, {
      name: "Milestone",
      deadlineAt: VALID_DATE,
    });
    assert.equal(calls[1].url, `/api/teams/${VALID_UUID}/milestones`);
    assert.equal(calls[1].method, "POST");

    await updateMilestone(VALID_UUID_2, {
      name: "Milestone",
      deadlineAt: VALID_DATE,
      expectedVersion: 1,
    });
    assert.equal(calls[2].url, `/api/milestones/${VALID_UUID_2}`);
    assert.equal(calls[2].method, "PATCH");

    await confirmMilestoneCompletion(VALID_UUID_2, { expectedVersion: 2 });
    assert.equal(
      calls[3].url,
      `/api/milestones/${VALID_UUID_2}/confirm-completion`,
    );
    assert.equal(calls[3].method, "POST");
    assert(calls[3].body?.includes('"expectedVersion":2'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
