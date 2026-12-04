import type { ApiFailure, FieldErrors } from "./types";

export class ClientApiError extends Error {
  constructor(public status: number, message: string, public fields: FieldErrors = {}) {
    super(message);
  }
}

/**
 * Phiên đăng nhập hết hạn (HTTP 401) thì đưa người dùng về trang đăng nhập thay vì
 * chỉ hiển thị thông báo lỗi. Chỉ chạy trong trình duyệt.
 */
export function redirectToLoginIfExpired(status: number): boolean {
  if (status !== 401 || typeof window === "undefined") return false;
  window.location.replace("/login?expired=1");
  return true;
}

export async function readApiResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = body as ApiFailure | null;
    throw new ClientApiError(response.status, failure?.error?.message ?? "Yêu cầu chưa hoàn tất. Vui lòng thử lại.", failure?.error?.details?.fields ?? {});
  }
  return body as T;
}
