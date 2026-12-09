import { redactEvidence, visibilityKeys } from './risk-redaction.js';

const TASK = '11111111-1111-4111-8111-111111111111';
const ALICE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const manager = { userId: 'mmmmmmmm', isManager: true };
const alice = { userId: ALICE, isManager: false };
const bob = { userId: BOB, isManager: false };

const row = (
  field: string,
  value: unknown,
  groupKey: string | null = 'g1',
  ruleId: string | null = 'R09',
) => ({ ruleId, groupKey, field, value });

const aliceGroup = [
  row('subjectUserId', ALICE),
  row('approvedWeeklyHours', 10),
  row('availableHours', 20),
  row('cumulativeRemainingHours', 25),
  row('workloadRatioPercent', 125),
  row('horizonAt', '2026-12-11T00:00:00.000Z'),
];

const fields = (rows: { field: string }[]) => rows.map((r) => r.field);

describe('redactEvidence R09 (C46-P3B-R02)', () => {
  it('Member khác chỉ thấy trường tổng hợp trong allowlist, dưới khóa aggregate', () => {
    const out = redactEvidence(TASK, aliceGroup, bob);
    expect(fields(out)).toEqual(['workloadRatioPercent', 'horizonAt']);
    expect(new Set(out.map((r) => r.visibilityKey))).toEqual(
      new Set([visibilityKeys.workloadAggregate(TASK)]),
    );
  });

  it('chính người đó và Manager thấy đủ, dưới khóa workload của người đó', () => {
    for (const viewer of [alice, manager]) {
      const out = redactEvidence(TASK, aliceGroup, viewer);
      expect(out).toHaveLength(aliceGroup.length);
      expect(
        out.every(
          (r) => r.visibilityKey === visibilityKeys.workload(TASK, ALICE),
        ),
      ).toBe(true);
    }
  });

  it('trường mới của engine ngoài allowlist bị ẩn với Member khác', () => {
    const out = redactEvidence(
      TASK,
      [...aliceGroup, row('newPrivateHours', 3)],
      bob,
    );
    expect(fields(out)).not.toContain('newPrivateHours');
  });

  it('R09 thiếu groupKey hoặc nhóm không có subjectUserId: Member không thấy, Manager thấy dưới khóa riêng', () => {
    const orphan = [
      row('cumulativeRemainingHours', 25, null),
      row('workloadRatioPercent', 125, 'g-missing'),
    ];
    for (const viewer of [alice, bob])
      expect(redactEvidence(TASK, orphan, viewer)).toEqual([]);
    const out = redactEvidence(TASK, orphan, manager);
    expect(out.map((r) => r.visibilityKey)).toEqual([
      visibilityKeys.workloadUnscoped(TASK),
      visibilityKeys.workloadUnscoped(TASK),
    ]);
  });

  it('trường workload riêng gắn rule khác R09 cũng không rơi về khóa task', () => {
    const out = redactEvidence(
      TASK,
      [row('availableHours', 20, null, 'R03')],
      bob,
    );
    expect(out).toEqual([]);
  });

  it('evidence không phải workload giữ khóa task', () => {
    const out = redactEvidence(TASK, [row('progress', 30, null, 'R03')], bob);
    expect(out).toEqual([
      expect.objectContaining({
        field: 'progress',
        visibilityKey: visibilityKeys.task(TASK),
      }),
    ]);
  });
});
