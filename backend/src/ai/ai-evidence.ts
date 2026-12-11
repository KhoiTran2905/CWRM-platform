import { isUUID } from 'class-validator';
import type { AiContext, AiEvidence } from './ai-context.port.js';

const sources = new Set(['task', 'evaluation', 'rule', 'impact']);
const units = new Set(['hours', 'percent']);
const riskLevels = new Set(['LOW', 'MEDIUM', 'HIGH']);
const numbers = new Set([
  'remainingHours',
  'blockerHours',
  'affectedTaskCount',
  'incompletePredecessorCount',
  'activeResponsibleCount',
  'requiredPeople',
  'reviewHours',
  'milestoneRemainingHours',
  'elapsedHours',
  'thresholdHours',
  'approvedWeeklyHours',
  'remainingContinuousHoursToDeadline',
  'availableHours',
  'cumulativeRemainingHours',
  'workloadRatioPercent',
  'mediumThresholdPercent',
  'highThresholdPercent',
]);
const timestamps = new Set([
  'deadlineAt',
  'openBlockerSince',
  'currentReviewSince',
  'currentInProgressSince',
  'lastQualifyingActivityAt',
  'horizonAt',
]);
const enums: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['priority', new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])],
  ['deadlineType', new Set(['FIXED', 'FLEXIBLE'])],
  ['status', new Set(['TO_DO', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE'])],
  ['reason', new Set(['NO_QUALIFYING_ACTIVITY'])],
  [
    'reasonCode',
    new Set([
      'CAPACITY_NOT_DECLARED',
      'CAPACITY_NOT_APPROVED',
      'CAPACITY_ZERO',
      'REMAINING_EFFORT_MISSING',
    ]),
  ],
]);

const opaqueId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const timestamp =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export function contextVisibilityKeys(context: AiContext): Set<string> {
  return new Set([
    context.visibilityKey,
    ...context.evidence.map((fact) => fact.visibilityKey),
  ]);
}

export function isVisibilityKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$/.test(value)
  );
}

/** Defense-in-depth for the structured facts exposed by the baseline risk engine. */
function safeValue(field: string, value: unknown): boolean {
  if (field === 'progress') {
    return (
      value === null ||
      (typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 100)
    );
  }
  if (numbers.has(field)) {
    const minimum =
      field === 'remainingHours' || field === 'milestoneRemainingHours'
        ? -Number.MAX_SAFE_INTEGER
        : 0;
    return (
      value === null ||
      (typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= minimum &&
        value <= Number.MAX_SAFE_INTEGER)
    );
  }
  if (timestamps.has(field)) {
    return (
      value === null ||
      (typeof value === 'string' &&
        timestamp.test(value) &&
        Number.isFinite(Date.parse(value)))
    );
  }
  return typeof value === 'string' && (enums.get(field)?.has(value) ?? false);
}

function projectFact(
  item: AiEvidence,
  snapshotId: string | null,
): AiEvidence | null {
  if (
    !item ||
    typeof item.id !== 'string' ||
    !opaqueId.test(item.id) ||
    (item.provenance !== 'TASK_FACT' &&
      (item.provenance !== 'SNAPSHOT_EVIDENCE' || snapshotId === null)) ||
    !sources.has(item.source) ||
    !safeValue(item.field, item.value) ||
    !isVisibilityKey(item.visibilityKey)
  ) {
    return null;
  }
  return {
    id: item.id,
    provenance: item.provenance,
    source: item.source,
    field: item.field,
    value: item.value,
    ruleId:
      typeof item.ruleId === 'string' &&
      /^R(?:0[1-9]|1[0-3])$/.test(item.ruleId)
        ? item.ruleId
        : undefined,
    unit:
      typeof item.unit === 'string' && units.has(item.unit) ? item.unit : null,
    groupId:
      typeof item.groupId === 'string' && opaqueId.test(item.groupId)
        ? item.groupId
        : null,
    visibilityKey: item.visibilityKey,
  };
}

export function projectContext(context: AiContext): AiContext | null {
  if (
    !isVisibilityKey(context.visibilityKey) ||
    (context.snapshotId !== null && !isUUID(context.snapshotId, 'all')) ||
    (context.riskLevel !== null && !riskLevels.has(context.riskLevel)) ||
    !Array.isArray(context.evidence)
  ) {
    return null;
  }

  const evidence: AiEvidence[] = [];
  const ids = new Set<string>();
  for (const row of context.evidence) {
    const fact = projectFact(row, context.snapshotId);
    if (!fact) continue;
    if (ids.has(fact.id)) return null;
    ids.add(fact.id);
    evidence.push(fact);
  }
  return {
    snapshotId: context.snapshotId,
    riskLevel: context.snapshotId === null ? null : context.riskLevel,
    visibilityKey: context.visibilityKey,
    evidence: evidence.sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id))),
  };
}
