import { accessToken } from "@/lib/auth/server";
import { taskBackendRequest } from "@/lib/task/backend";
import { TaskApiError } from "@/lib/task/errors";
import type {
  Milestone,
  MilestoneCreateInput,
  MilestoneListQuery,
  MilestonePage,
  MilestonePatchInput,
} from "./contract";
import {
  isUuid,
  milestoneListQueryToSearchParams,
  parseMilestoneListQuery,
  validateMilestoneConfirmInput,
  validateMilestoneCreateInput,
  validateMilestonePatchInput,
  type ValidationResult,
} from "./validation";

export interface MilestoneCollectionConfig {
  maxPages?: number;
  pageSize?: number;
}

export interface MilestoneCollectionResult {
  items: Milestone[];
  failed: boolean;
  truncated: boolean;
}

const DEFAULT_MAX_PAGES = 50;
const DEFAULT_PAGE_SIZE = 100;

async function requireToken(): Promise<string> {
  const token = await accessToken();
  if (!token) {
    throw new TaskApiError(
      401,
      "UNAUTHENTICATED",
      "Vui lòng đăng nhập để tiếp tục.",
    );
  }
  return token;
}

function unwrap<T>(result: ValidationResult<T>): T {
  if (!result.ok) {
    throw new TaskApiError(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { fields: result.fields },
    );
  }
  return result.value;
}

function requireUuid(value: string, field: string): string {
  if (!isUuid(value)) {
    throw new TaskApiError(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { fields: { [field]: [`${field} phải có định dạng UUID hợp lệ.`] } },
    );
  }
  return value;
}

function readPage(
  raw: unknown,
  expectedPage: number,
): { items: Milestone[]; pageSize: number; total: number } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const pageData = raw as {
    items?: unknown;
    page?: unknown;
    pageSize?: unknown;
    total?: unknown;
  };
  if (!Array.isArray(pageData.items)) return null;
  if (
    typeof pageData.page !== "number" ||
    !Number.isInteger(pageData.page) ||
    pageData.page < 1 ||
    pageData.page !== expectedPage
  ) {
    return null;
  }
  if (
    typeof pageData.pageSize !== "number" ||
    !Number.isInteger(pageData.pageSize) ||
    pageData.pageSize < 1
  ) {
    return null;
  }
  if (
    typeof pageData.total !== "number" ||
    !Number.isInteger(pageData.total) ||
    pageData.total < 0
  ) {
    return null;
  }
  const items = pageData.items as Milestone[];
  if (items.length > pageData.pageSize) return null;
  return { items, pageSize: pageData.pageSize, total: pageData.total };
}

/**
 * Tải toàn bộ milestone của một team qua cơ chế phân trang nghiêm ngặt.
 * Không cắt ngầm: sai lệch page/pageSize/total hoặc lỗi giữa chừng trả
 * failed=true; chạm giới hạn trang khi vẫn còn dữ liệu trả truncated=true.
 */
export async function collectAllMilestones(
  fetchPage: (page: number, pageSize: number) => Promise<MilestonePage>,
  config: MilestoneCollectionConfig = {},
): Promise<MilestoneCollectionResult> {
  const maxPages = config.maxPages ?? DEFAULT_MAX_PAGES;
  const pageSize = config.pageSize ?? DEFAULT_PAGE_SIZE;
  const collected: Milestone[] = [];
  let expectedTotal: number | undefined;

  try {
    for (let page = 1; page <= maxPages; page += 1) {
      const raw: unknown = await fetchPage(page, pageSize);
      const pageData = readPage(raw, page);
      if (!pageData) {
        return { items: collected, failed: true, truncated: false };
      }

      if (expectedTotal === undefined) {
        expectedTotal = pageData.total;
      } else if (pageData.total !== expectedTotal) {
        return { items: collected, failed: true, truncated: false };
      }

      collected.push(...pageData.items);
      if (collected.length > expectedTotal) {
        return { items: collected, failed: true, truncated: false };
      }
      if (collected.length === expectedTotal) {
        return { items: collected, failed: false, truncated: false };
      }
      if (pageData.items.length === 0) {
        return { items: collected, failed: true, truncated: false };
      }
      if (pageData.items.length < pageData.pageSize) {
        return { items: collected, failed: true, truncated: false };
      }
    }

    return { items: collected, failed: false, truncated: true };
  } catch {
    return { items: collected, failed: true, truncated: false };
  }
}

/** Dùng cho Server Component; cùng contract và validation với proxy. */
export async function listMilestonesServer(
  teamId: string,
  query: MilestoneListQuery = {},
): Promise<MilestonePage> {
  const token = await requireToken();
  const id = requireUuid(teamId, "teamId");
  const params = milestoneListQueryToSearchParams(query);
  const validated = unwrap(parseMilestoneListQuery(params));
  const search = milestoneListQueryToSearchParams(validated);
  return taskBackendRequest<MilestonePage>(
    `/teams/${encodeURIComponent(id)}/milestones?${search.toString()}`,
    { token },
  );
}

export async function listAllTeamMilestonesServer(
  teamId: string,
  config: MilestoneCollectionConfig = {},
): Promise<MilestoneCollectionResult> {
  const token = await requireToken();
  const id = requireUuid(teamId, "teamId");
  return collectAllMilestones(async (page, pageSize) => {
    const search = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    return taskBackendRequest<MilestonePage>(
      `/teams/${encodeURIComponent(id)}/milestones?${search.toString()}`,
      { token },
    );
  }, config);
}

export async function createMilestoneServer(
  teamId: string,
  input: unknown,
): Promise<Milestone> {
  const token = await requireToken();
  const id = requireUuid(teamId, "teamId");
  const body = unwrap<MilestoneCreateInput>(
    validateMilestoneCreateInput(input),
  );
  return taskBackendRequest<Milestone>(
    `/teams/${encodeURIComponent(id)}/milestones`,
    { method: "POST", body, token },
  );
}

export async function updateMilestoneServer(
  milestoneId: string,
  input: unknown,
): Promise<Milestone> {
  const token = await requireToken();
  const id = requireUuid(milestoneId, "milestoneId");
  const body = unwrap<MilestonePatchInput>(validateMilestonePatchInput(input));
  return taskBackendRequest<Milestone>(
    `/milestones/${encodeURIComponent(id)}`,
    { method: "PATCH", body, token },
  );
}

export async function confirmMilestoneCompletionServer(
  milestoneId: string,
  input: unknown,
): Promise<Milestone> {
  const token = await requireToken();
  const id = requireUuid(milestoneId, "milestoneId");
  const body = unwrap(validateMilestoneConfirmInput(input));
  return taskBackendRequest<Milestone>(
    `/milestones/${encodeURIComponent(id)}/confirm-completion`,
    { method: "POST", body, token },
  );
}
