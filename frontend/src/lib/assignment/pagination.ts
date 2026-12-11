import { TaskApiError } from "@/lib/task/errors";

export interface CollectedItems<T> { items: T[]; total: number }
export interface ApiPage<T> extends CollectedItems<T> { page: number; pageSize: number }

function invalid(message: string): never {
  throw new TaskApiError(502, "INVALID_API_RESPONSE", message);
}

/** Reject missing/inconsistent PageMeta; never turn a broken page into an empty list. */
export function validatePage<T>(raw: unknown, page?: number, pageSize?: number): ApiPage<T> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid("Không đọc được danh sách từ hệ thống.");
  const data = raw as ApiPage<T>;
  if (!Array.isArray(data.items) || !Number.isInteger(data.page) || data.page < 1 ||
      !Number.isInteger(data.pageSize) || data.pageSize < 1 || data.pageSize > 100 ||
      !Number.isInteger(data.total) || data.total < 0 ||
      (page !== undefined && data.page !== page) ||
      (pageSize !== undefined && data.pageSize !== pageSize) ||
      data.items.length > data.pageSize) invalid("Danh sách trả về thiếu hoặc sai thông tin phân trang.");
  const expected = Math.min(data.pageSize, Math.max(0, data.total - (data.page - 1) * data.pageSize));
  if (data.items.length !== expected) invalid("Danh sách trả về chưa đủ dữ liệu. Vui lòng tải lại.");
  return data;
}

/** Bounded complete collection for selection/decision lists, with no partial-success fallback. */
export async function collectComplete<T>(
  fetchPage: (page: number, pageSize: number) => Promise<unknown>,
  pageSize = 100,
  maxPages = 20,
): Promise<CollectedItems<T>> {
  const items: T[] = [];
  let total: number | undefined;
  const ids = new Set<string>();
  for (let page = 1; page <= maxPages; page += 1) {
    const data = validatePage<T>(await fetchPage(page, pageSize), page, pageSize);
    if (total !== undefined && total !== data.total) invalid("Danh sách đã thay đổi trong lúc tải. Vui lòng tải lại.");
    total = data.total;
    for (const item of data.items) {
      if (!item || typeof item !== "object") invalid("Danh sách chứa dữ liệu không hợp lệ.");
      const id = (item as { id?: unknown }).id;
      if (typeof id === "string") {
        if (ids.has(id)) invalid("Danh sách bị trùng giữa các trang. Vui lòng tải lại.");
        ids.add(id);
      }
    }
    items.push(...data.items);
    if (items.length === total) return { items, total };
  }
  invalid("Danh sách quá lớn để tải đầy đủ. Vui lòng thu hẹp phạm vi hoặc thử lại.");
}
