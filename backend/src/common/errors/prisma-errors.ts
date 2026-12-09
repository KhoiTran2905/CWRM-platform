/**
 * Nhận diện lỗi của Prisma theo mã, không phụ thuộc lớp lỗi cụ thể của client sinh ra.
 * P2002: vi phạm unique (gồm cả index lower(name) chỉ có trong SQL); P2003: vi phạm khóa ngoại.
 */
export function isUniqueViolation(error: unknown): boolean {
  return prismaCode(error) === 'P2002';
}

/**
 * Postgres báo deadlock (40P01) hoặc serialization failure (40001); chạy lại transaction là an toàn.
 * Query của client ra P2034; $queryRaw/$executeRaw (SELECT ... FOR UPDATE) ra P2010 với kind TransactionWriteConflict (C49-QA20).
 */
export function isTransactionConflict(error: unknown): boolean {
  const code = prismaCode(error);
  if (code === 'P2034') return true;
  if (code !== 'P2010') return false;
  const meta = (
    error as { meta?: { driverAdapterError?: { cause?: { kind?: unknown } } } }
  ).meta;
  return meta?.driverAdapterError?.cause?.kind === 'TransactionWriteConflict';
}

export function isForeignKeyViolation(error: unknown): boolean {
  return prismaCode(error) === 'P2003';
}

function prismaCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}
