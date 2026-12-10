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

describe('CWRM-46 #10584 workload subject validation', () => {
  it.each([
    { check: 'R02-A empty subject', markers: [row('subjectUserId', '')] },
    {
      check: 'R02-B invalid subject',
      markers: [row('subjectUserId', 'not-a-uuid')],
    },
    {
      check: 'R02-C conflicting subjects',
      markers: [row('subjectUserId', ALICE), row('subjectUserId', BOB)],
    },
    {
      check: 'R02-D reversed conflicting subjects',
      markers: [row('subjectUserId', BOB), row('subjectUserId', ALICE)],
    },
    {
      check: 'valid then invalid',
      markers: [row('subjectUserId', BOB), row('subjectUserId', 'invalid')],
    },
    {
      check: 'invalid then valid',
      markers: [row('subjectUserId', 'invalid'), row('subjectUserId', BOB)],
    },
    {
      check: 'conflict followed by the original valid subject',
      markers: [
        row('subjectUserId', BOB),
        row('subjectUserId', ALICE),
        row('subjectUserId', BOB),
      ],
    },
    {
      check: 'whitespace-only marker',
      markers: [row('subjectUserId', ' ')],
    },
    {
      check: 'non-string marker among valid duplicates',
      markers: [
        row('subjectUserId', BOB),
        row('subjectUserId', 123),
        row('subjectUserId', BOB),
      ],
    },
  ])(
    '$check stays Manager-only without an attributable subject',
    ({ markers }) => {
      const rows = [
        ...markers,
        row('approvedWeeklyHours', 777),
        row('workloadRatioPercent', 125),
      ];
      expect
        .soft(
          redactEvidence(TASK, rows, bob).map(({ field, visibilityKey }) => ({
            field,
            visibilityKey,
          })),
          'a Member must see neither private nor aggregate values for an unresolved subject',
        )
        .toEqual([]);
      expect(
        redactEvidence(TASK, rows, manager).map(
          ({ visibilityKey }) => visibilityKey,
        ),
        'each unresolved row must use the dedicated Manager-only scope',
      ).toEqual(rows.map(() => visibilityKeys.workloadUnscoped(TASK)));
    },
  );

  it('accepts duplicate markers for the same UUID regardless of case or row order', () => {
    const rows = [
      ...aliceGroup,
      row('subjectUserId', ALICE),
      row('subjectUserId', ALICE.toUpperCase()),
    ];
    for (const ordered of [rows, [...rows].reverse()]) {
      expect(
        redactEvidence(TASK, ordered, {
          ...alice,
          userId: ALICE.toUpperCase(),
        }),
      ).toEqual(
        ordered.map((fact) => ({
          ...fact,
          visibilityKey: visibilityKeys.workload(TASK, ALICE),
        })),
      );
      expect(fields(redactEvidence(TASK, ordered, bob)).sort()).toEqual([
        'horizonAt',
        'workloadRatioPercent',
      ]);
    }
  });

  it('R02-F grants a valid owner and limits another Member to the five allowed aggregates', () => {
    const rows = [
      ...aliceGroup,
      row('remainingContinuousHoursToDeadline', 24),
      row('mediumThresholdPercent', 100),
      row('highThresholdPercent', 125),
      row('unknownR09Field', 999),
    ];
    const own = redactEvidence(TASK, rows, alice);
    expect(own.map(({ field }) => field)).toEqual(fields(rows));
    expect(new Set(own.map(({ visibilityKey }) => visibilityKey))).toEqual(
      new Set([visibilityKeys.workload(TASK, ALICE)]),
    );
    const other = redactEvidence(TASK, rows, bob);
    expect(fields(other)).toEqual([
      'workloadRatioPercent',
      'horizonAt',
      'remainingContinuousHoursToDeadline',
      'mediumThresholdPercent',
      'highThresholdPercent',
    ]);
    expect(new Set(other.map(({ visibilityKey }) => visibilityKey))).toEqual(
      new Set([visibilityKeys.workloadAggregate(TASK)]),
    );
  });
});
