-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "task_id" UUID,
    "milestone_id" UUID,
    "current_snapshot_id" UUID,
    "type" VARCHAR(24) NOT NULL,
    "group_key" VARCHAR(240) NOT NULL,
    "rule_id" VARCHAR(3),
    "risk_level" VARCHAR(8),
    "status" VARCHAR(12) NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_recipients" (
    "id" UUID NOT NULL,
    "alert_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "recipient_labels" VARCHAR(8)[] NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alert_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "alerts_task_id_status_idx" ON "alerts"("task_id", "status");

-- CreateIndex
CREATE INDEX "alerts_group_key_status_idx" ON "alerts"("group_key", "status");

-- CreateIndex
CREATE INDEX "alert_recipients_user_id_read_at_idx" ON "alert_recipients"("user_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "alert_recipients_alert_id_user_id_key" ON "alert_recipients"("alert_id", "user_id");

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "milestones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_current_snapshot_id_fkey" FOREIGN KEY ("current_snapshot_id") REFERENCES "risk_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_recipients" ADD CONSTRAINT "alert_recipients_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_recipients" ADD CONSTRAINT "alert_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Miền giá trị theo contract 0.3.7-draft (Alert/AlertRecipient); chỉ có trong SQL.
ALTER TABLE "alerts"
    ADD CONSTRAINT "alerts_type_check" CHECK ("type" IN ('RISK', 'EARLY_DEPENDENCY', 'MILESTONE_CONFIRMATION')),
    ADD CONSTRAINT "alerts_status_check" CHECK ("status" IN ('OPEN', 'RESOLVED')),
    ADD CONSTRAINT "alerts_resolved_check" CHECK (("status" = 'RESOLVED') = ("resolved_at" IS NOT NULL)),
    ADD CONSTRAINT "alerts_subject_check" CHECK (
        CASE WHEN "type" = 'MILESTONE_CONFIRMATION'
             THEN "milestone_id" IS NOT NULL AND "task_id" IS NULL
             ELSE "task_id" IS NOT NULL AND "milestone_id" IS NULL END),
    ADD CONSTRAINT "alerts_rule_id_check" CHECK ("rule_id" IS NULL OR "rule_id" ~ '^R(0[1-9]|1[0-3])$'),
    ADD CONSTRAINT "alerts_risk_level_check" CHECK ("risk_level" IS NULL OR "risk_level" IN ('LOW', 'MEDIUM', 'HIGH'));

-- Mỗi nguyên nhân chỉ có một alert OPEN; alert đã RESOLVED giữ lại làm lịch sử.
CREATE UNIQUE INDEX "alerts_open_key" ON "alerts" ("type", "task_id", "milestone_id", "group_key")
    NULLS NOT DISTINCT WHERE "status" = 'OPEN';

ALTER TABLE "alert_recipients"
    ADD CONSTRAINT "alert_recipients_labels_check" CHECK (
        cardinality("recipient_labels") > 0 AND "recipient_labels" <@ ARRAY['A', 'R', 'MANAGER']::VARCHAR(8)[]);
