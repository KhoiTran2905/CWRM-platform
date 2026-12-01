import assert from "node:assert/strict";
import test from "node:test";
import { BackendError } from "@/lib/auth/server";
import {
  collectAllPages,
  normalizeMySkillsResponse,
  withPageQuery,
} from "./adapter-helpers";

test("normalizeMySkillsResponse: chấp nhận MySkillSet hợp lệ kể cả tập kỹ năng rỗng", () => {
  assert.deepEqual(normalizeMySkillsResponse({ skillIds: [], version: 0 }), {
    skillIds: [],
    version: 0,
  });
  assert.deepEqual(
    normalizeMySkillsResponse({ skillIds: ["s-1", "s-2"], version: 3 }),
    { skillIds: ["s-1", "s-2"], version: 3 },
  );
});

test("normalizeMySkillsResponse: từ chối response thiếu version, thiếu skillIds hoặc dùng labelIds cũ", () => {
  for (const invalidBody of [
    null,
    [],
    { skillIds: ["s-1"] },
    { skillIds: ["s-1"], skillsVersion: 2 },
    { version: 1 },
    { labelIds: ["s-1"], version: 1 },
    { skillIds: [123], version: 1 },
    { skillIds: [], version: -1 },
  ]) {
    assert.throws(
      () => normalizeMySkillsResponse(invalidBody),
      (error: unknown) =>
        error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
    );
  }
});

test("collectAllPages: tải đủ nhiều trang khi vượt quá 100 mục", async () => {
  const all = Array.from({ length: 205 }, (_, index) => ({ id: `item-${index + 1}` }));
  const seenPages: number[] = [];

  const result = await collectAllPages<{ id: string }>(async (page, pageSize) => {
    seenPages.push(page);
    const start = (page - 1) * pageSize;
    return {
      items: all.slice(start, start + pageSize),
      page,
      pageSize,
      total: all.length,
    };
  });

  assert.deepEqual(seenPages, [1, 2, 3]);
  assert.equal(result.length, 205);
  assert.equal(result[0]?.id, "item-1");
  assert.equal(result[204]?.id, "item-205");
});

test("collectAllPages: báo INVALID_API_RESPONSE khi total/trang bất thường hoặc vượt giới hạn trang", async () => {
  await assert.rejects(
    () =>
      collectAllPages(async (page, pageSize) => ({
        items: [{ id: "1" }, { id: "2" }],
        page,
        pageSize,
        total: 1,
      })),
    (error: unknown) =>
      error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
  );

  await assert.rejects(
    () =>
      collectAllPages(async (page, pageSize) => ({
        items: [],
        page,
        pageSize,
        total: 5,
      })),
    (error: unknown) =>
      error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
  );

  await assert.rejects(
    () =>
      collectAllPages(
        async (page, pageSize) => ({
          items: Array.from({ length: 10 }, (_, idx) => ({ id: String(idx) })),
          page,
          pageSize,
          total: 50,
        }),
        10,
        2,
      ),
    (error: unknown) =>
      error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
  );
});

test("collectAllPages: báo INVALID_API_RESPONSE khi thiếu page/pageSize/total, page không khớp, total đổi hoặc items vượt pageSize", async () => {
  for (const invalidPage of [
    { items: [{ id: "1" }], page: 1, pageSize: 10 },
    { items: [{ id: "1" }], pageSize: 10, total: 1 },
    { items: [{ id: "1" }], page: 1, total: 1 },
    { items: [{ id: "1" }], page: 0, pageSize: 10, total: 1 },
    { items: [{ id: "1" }], page: 1, pageSize: 0, total: 1 },
    { items: [{ id: "1" }], page: 1, pageSize: 10, total: -1 },
    { items: [{ id: "1" }, { id: "2" }], page: 1, pageSize: 1, total: 2 },
  ]) {
    await assert.rejects(
      () => collectAllPages(async () => invalidPage, 10),
      (error: unknown) =>
        error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
    );
  }

  // Repeated / mismatched page number on page 2
  await assert.rejects(
    () =>
      collectAllPages(
        async (page, pageSize) => ({
          items: Array.from({ length: pageSize }, (_, idx) => ({ id: `${page}-${idx}` })),
          page: 1,
          pageSize,
          total: 20,
        }),
        10,
      ),
    (error: unknown) =>
      error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
  );

  // Total changes between page 1 and page 2
  await assert.rejects(
    () =>
      collectAllPages(
        async (page, pageSize) => ({
          items: Array.from({ length: pageSize }, (_, idx) => ({ id: `${page}-${idx}` })),
          page,
          pageSize,
          total: page === 1 ? 20 : 25,
        }),
        10,
      ),
    (error: unknown) =>
      error instanceof BackendError && error.code === "INVALID_API_RESPONSE",
  );
});

test("withPageQuery: nối query phân trang đúng khi path đã có hoặc chưa có query", () => {
  assert.equal(withPageQuery("/workspace-invitations", 2, 100), "/workspace-invitations?page=2&pageSize=100");
  assert.equal(withPageQuery("/tasks?status=TODO", 3, 50), "/tasks?status=TODO&page=3&pageSize=50");
});
