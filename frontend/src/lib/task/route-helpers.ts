import { NextResponse } from "next/server";
import { ACCESS_COOKIE } from "@/lib/auth/server";
import { TaskApiError, type FieldErrors } from "./errors";

export function taskJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function validationFailure(fields: FieldErrors): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "VALIDATION_ERROR",
        message: "Dữ liệu gửi lên không hợp lệ.",
        details: { fields },
      },
    },
    { status: 400 },
  );
}

/** Giữ nguyên code/message/details của backend; xóa cookie khi token hết hạn. */
export function taskFailureResponse(error: unknown): NextResponse {
  if (error instanceof TaskApiError) {
    const response = NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      },
      { status: error.status },
    );
    if (error.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại.",
        details: {},
      },
    },
    { status: 500 },
  );
}

export async function readJsonObject(
  request: Request,
): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}
