-- CreateTable
CREATE TABLE "risk_snapshots" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "risk_level" VARCHAR(8) NOT NULL,
    "base_level" VARCHAR(8) NOT NULL,
    "evaluation_coverage" VARCHAR(12) NOT NULL,
    "evaluated_at" TIMESTAMPTZ(3) NOT NULL,
    "rule_version" VARCHAR(80) NOT NULL,
    "triggered_rules" TEXT[] NOT NULL,
    "input_fingerprint" VARCHAR(80) NOT NULL,
    "input_context" JSONB NOT NULL,
    "trigger_source" VARCHAR(12) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "risk_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_evidence" (
    "id" UUID NOT NULL,
    "risk_snapshot_id" UUID NOT NULL,
    "evidence_key" VARCHAR(40) NOT NULL,
    "group_key" VARCHAR(40),
    "source" VARCHAR(16) NOT NULL,
    "rule_id" VARCHAR(3),
    "field" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "unit" VARCHAR(32),
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "risk_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_evaluation_gaps" (
    "id" UUID NOT NULL,
    "snapshot_id" UUID NOT NULL,
    "rule_id" VARCHAR(3) NOT NULL,
    "horizon_at" TIMESTAMPTZ(3),
    "subject_user_id" UUID,
    "reason_code" VARCHAR(32) NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "risk_evaluation_gaps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "risk_snapshots_task_id_evaluated_at_idx" ON "risk_snapshots"("task_id", "evaluated_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "risk_evidence_risk_snapshot_id_evidence_key_key" ON "risk_evidence"("risk_snapshot_id", "evidence_key");

-- CreateIndex
CREATE INDEX "risk_evaluation_gaps_snapshot_id_rule_id_horizon_at_subject_idx" ON "risk_evaluation_gaps"("snapshot_id", "rule_id", "horizon_at", "subject_user_id");

-- AddForeignKey
ALTER TABLE "risk_snapshots" ADD CONSTRAINT "risk_snapshots_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_evidence" ADD CONSTRAINT "risk_evidence_risk_snapshot_id_fkey" FOREIGN KEY ("risk_snapshot_id") REFERENCES "risk_snapshots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_evaluation_gaps" ADD CONSTRAINT "risk_evaluation_gaps_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "risk_snapshots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_evaluation_gaps" ADD CONSTRAINT "risk_evaluation_gaps_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Miền giá trị theo ERD 0.3.6 (chỉ có trong SQL, không thể hiện trong schema.prisma).
ALTER TABLE "risk_snapshots"
    ADD CONSTRAINT "risk_snapshots_risk_level_check" CHECK ("risk_level" IN ('LOW', 'MEDIUM', 'HIGH')),
    ADD CONSTRAINT "risk_snapshots_base_level_check" CHECK ("base_level" IN ('LOW', 'MEDIUM', 'HIGH')),
    ADD CONSTRAINT "risk_snapshots_coverage_check" CHECK ("evaluation_coverage" IN ('COMPLETE', 'PARTIAL')),
    ADD CONSTRAINT "risk_snapshots_trigger_source_check" CHECK ("trigger_source" IN ('EVENT', 'HOURLY', 'MANUAL')),
    ADD CONSTRAINT "risk_snapshots_fingerprint_check" CHECK ("input_fingerprint" ~ '^sha256:[0-9a-f]{64}$'),
    ADD CONSTRAINT "risk_snapshots_triggered_rules_check" CHECK (array_to_string("triggered_rules", ',') ~ '^(R(0[1-9]|1[0-3])(,R(0[1-9]|1[0-3]))*)?$');

ALTER TABLE "risk_evidence"
    ADD CONSTRAINT "risk_evidence_source_check" CHECK ("source" IN ('task', 'evaluation', 'rule', 'impact')),
    ADD CONSTRAINT "risk_evidence_rule_id_check" CHECK ("rule_id" IS NULL OR "rule_id" ~ '^R(0[1-9]|1[0-3])$');

ALTER TABLE "risk_evaluation_gaps"
    ADD CONSTRAINT "risk_evaluation_gaps_rule_id_check" CHECK ("rule_id" ~ '^R(0[1-9]|1[0-3])$'),
    ADD CONSTRAINT "risk_evaluation_gaps_reason_code_check" CHECK ("reason_code" IN ('CAPACITY_NOT_DECLARED', 'CAPACITY_NOT_APPROVED', 'CAPACITY_ZERO', 'REMAINING_EFFORT_MISSING'));
