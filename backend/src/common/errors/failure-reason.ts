/** Các nguyên nhân mất kết nối mà driver adapter phân loại; chỉ những giá trị này được ghi vào log (H54-RV01, C53-RV06). */
const KNOWN_CAUSES = new Map([
  ['DatabaseNotReachable', 'không kết nối được máy chủ cơ sở dữ liệu'],
  ['ConnectionClosed', 'kết nối bị đóng'],
  ['SocketTimeout', 'kết nối quá thời gian chờ'],
  ['TlsConnectionError', 'lỗi TLS'],
  ['TooManyConnections', 'hết kết nối khả dụng'],
  ['AuthenticationFailed', 'sai thông tin đăng nhập'],
  ['DatabaseAccessDenied', 'không có quyền vào cơ sở dữ liệu'],
  ['DatabaseDoesNotExist', 'cơ sở dữ liệu không tồn tại'],
]);

/**
 * Lý do cho log: thông báo cố định của nguyên nhân đã biết, kèm mã SQLSTATE và mã Prisma đúng định dạng.
 * error.message và phần còn lại của meta có thể chứa URL, user hay mật khẩu nên không bao giờ được ghi.
 */
export function failureReason(
  error: unknown,
  { includeDriverCodes = true }: { includeDriverCodes?: boolean } = {},
): string {
  const { code, meta } = (error ?? {}) as {
    code?: unknown;
    meta?: {
      driverAdapterError?: {
        cause?: { kind?: unknown; originalCode?: unknown };
      };
    };
  };
  const cause = meta?.driverAdapterError?.cause;
  const rawKind = cause?.kind;
  const kind = typeof rawKind === 'string' ? rawKind : '';
  const known = KNOWN_CAUSES.get(kind);
  const description = known
    ? `${kind} (${known})`
    : 'nguyên nhân không xác định';
  if (!includeDriverCodes) return description;
  const matching = (value: unknown, format: RegExp) =>
    typeof value === 'string' && format.test(value) ? value : undefined;
  return [
    description,
    known && matching(cause!.originalCode, /^[0-9A-Z]{5}$/),
    matching(code, /^P\d{4}$/),
  ]
    .filter(Boolean)
    .join(' ');
}
