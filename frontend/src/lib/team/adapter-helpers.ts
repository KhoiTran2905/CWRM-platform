import { BackendError } from "@/lib/auth/server";
import type { MySkillsResult } from "./types";

export const TEAM_PAGE_SIZE = 100;
export const TEAM_MAX_PAGES = 50;

export function withPageQuery(path: string, page: number, pageSize = TEAM_PAGE_SIZE): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}page=${page}&pageSize=${pageSize}`;
}

/**
 * Xác thực response MySkillSet { skillIds, version } theo OpenAPI 0.3.4-draft.
 * Không dùng expectedVersion dự phòng, không biến skillIds thiếu thành [] và
 * không fallback labelIds của contract cũ.
 */
export function normalizeMySkillsResponse(body: unknown): MySkillsResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BackendError(
      502,
      "INVALID_API_RESPONSE",
      "API trả tập kỹ năng không đúng định dạng dự kiến.",
    );
  }
  const data = body as { skillIds?: unknown; version?: unknown };
  if (
    !Array.isArray(data.skillIds) ||
    !data.skillIds.every((item) => typeof item === "string")
  ) {
    throw new BackendError(
      502,
      "INVALID_API_RESPONSE",
      "API trả thiếu hoặc sai kiểu danh sách skillIds.",
    );
  }
  if (
    typeof data.version !== "number" ||
    !Number.isInteger(data.version) ||
    data.version < 0
  ) {
    throw new BackendError(
      502,
      "INVALID_API_RESPONSE",
      "API trả thiếu hoặc sai kiểu version của tập kỹ năng.",
    );
  }
  return {
    skillIds: data.skillIds,
    version: data.version,
  };
}

/**
 * Tải đủ mọi trang của một danh sách có phân trang (tối đa TEAM_MAX_PAGES trang)
 * và dừng an toàn bằng INVALID_API_RESPONSE nếu API trả trang/total bất thường
 * thay vì cắt âm thầm danh sách.
 */
export async function collectAllPages<T>(
  fetchPage: (page: number, pageSize: number) => Promise<unknown>,
  pageSize = TEAM_PAGE_SIZE,
  maxPages = TEAM_MAX_PAGES,
): Promise<T[]> {
  const collected: T[] = [];
  let expectedTotal: number | undefined;

  for (let page = 1; page <= maxPages; page += 1) {
    const raw = await fetchPage(page, pageSize);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả danh sách không đúng định dạng dự kiến.",
      );
    }
    const pageData = raw as {
      items?: unknown;
      page?: unknown;
      pageSize?: unknown;
      total?: unknown;
    };
    if (!Array.isArray(pageData.items)) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả danh sách không đúng định dạng dự kiến.",
      );
    }
    if (
      typeof pageData.page !== "number" ||
      !Number.isInteger(pageData.page) ||
      pageData.page < 1
    ) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả số trang không hợp lệ.",
      );
    }
    if (pageData.page !== page) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả số trang không khớp với trang đã yêu cầu.",
      );
    }
    if (
      typeof pageData.pageSize !== "number" ||
      !Number.isInteger(pageData.pageSize) ||
      pageData.pageSize < 1
    ) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả kích thước trang không hợp lệ.",
      );
    }
    if (
      typeof pageData.total !== "number" ||
      !Number.isInteger(pageData.total) ||
      pageData.total < 0
    ) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả tổng số phần tử không hợp lệ.",
      );
    }

    if (expectedTotal === undefined) {
      expectedTotal = pageData.total;
    } else if (pageData.total !== expectedTotal) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả tổng số phần tử không nhất quán giữa các trang.",
      );
    }

    const batch = pageData.items as T[];
    if (batch.length > pageData.pageSize) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả số phần tử vượt quá kích thước trang.",
      );
    }

    collected.push(...batch);
    if (collected.length > expectedTotal) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả tổng số phần tử nhỏ hơn số mục đã nhận.",
      );
    }
    if (collected.length === expectedTotal) {
      return collected;
    }
    if (batch.length === 0) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả trang rỗng trước khi đủ tổng số phần tử.",
      );
    }
    if (batch.length < pageData.pageSize) {
      throw new BackendError(
        502,
        "INVALID_API_RESPONSE",
        "API trả thiếu dữ liệu so với tổng số phần tử.",
      );
    }
  }

  throw new BackendError(
    502,
    "INVALID_API_RESPONSE",
    "Danh sách vượt quá giới hạn số trang an toàn nên chưa thể tải đầy đủ.",
  );
}
