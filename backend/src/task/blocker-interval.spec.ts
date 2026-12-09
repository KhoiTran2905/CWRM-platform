import { continuousBlockerSince } from './task.service.js';

const t = (minute: number) => new Date(Date.UTC(2026, 11, 9, 8, minute));
const blocker = (opened: number, resolved: number | null = null) => ({
  openedAt: t(opened),
  resolvedAt: resolved === null ? null : t(resolved),
});

describe('continuousBlockerSince (C52-RV01)', () => {
  it('không còn blocker OPEN thì null', () => {
    expect(continuousBlockerSince([])).toBeNull();
    expect(continuousBlockerSince([blocker(0, 5)])).toBeNull();
  });

  it('blocker đã resolve chồng lấn kéo đầu khoảng về trước, kể cả nối nhiều tầng hoặc chạm đúng mốc', () => {
    expect(continuousBlockerSince([blocker(10, 20), blocker(15)])).toEqual(
      t(10),
    );
    expect(
      continuousBlockerSince([
        blocker(30),
        blocker(10, 22),
        blocker(0, 12),
        blocker(20, 30),
      ]),
    ).toEqual(t(0));
  });

  it('có quãng không còn blocker OPEN thì khoảng mới bắt đầu lại', () => {
    expect(continuousBlockerSince([blocker(0, 10), blocker(11)])).toEqual(
      t(11),
    );
    expect(continuousBlockerSince([blocker(5), blocker(8)])).toEqual(t(5));
  });
});
