import { isTransactionConflict } from './prisma-errors.js';

const rawError = (kind: string) => ({
  code: 'P2010',
  meta: { driverAdapterError: { cause: { originalCode: '40P01', kind } } },
});

describe('isTransactionConflict', () => {
  it('nhận P2034 và P2010 có kind TransactionWriteConflict', () => {
    expect(isTransactionConflict({ code: 'P2034' })).toBe(true);
    expect(isTransactionConflict(rawError('TransactionWriteConflict'))).toBe(
      true,
    );
  });

  it('không coi lỗi raw query khác hay lỗi không phải Prisma là xung đột', () => {
    expect(isTransactionConflict(rawError('UniqueConstraintViolation'))).toBe(
      false,
    );
    expect(isTransactionConflict({ code: 'P2010' })).toBe(false);
    expect(isTransactionConflict({ code: 'P2002' })).toBe(false);
    expect(isTransactionConflict(new Error('x'))).toBe(false);
    expect(isTransactionConflict(null)).toBe(false);
  });
});
