-- WP-024A (Direct Assignment core): bảng assignments theo ERD CWRM-11. R hiệu lực là ACCEPTED chưa kết thúc.
-- Partial unique và CHECK ở cuối file vì Prisma Schema không biểu diễn được.

-- CreateEnum
CREATE TYPE "assignment_status" AS ENUM ('PENDING_ACCEPTANCE', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "assignment_source" AS ENUM ('DIRECT', 'OPEN_WORK', 'REPLACEMENT');

-- CreateEnum
CREATE TYPE "assignment_ended_reason" AS ENUM ('DECLINED', 'CANCELLED_BY_MANAGER', 'WITHDRAWN', 'REPLACED', 'ENDED_BY_MANAGER');

-- CreateTable
CREATE TABLE "assignments" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "assigned_by_user_id" UUID NOT NULL,
    "status" "assignment_status" NOT NULL,
    "source" "assignment_source" NOT NULL,
    "open_work_request_id" UUID,
    "task_role_id" UUID,
    "replaces_assignment_id" UUID,
    "responded_at" TIMESTAMPTZ(3),
    "response_reason" TEXT,
    "ended_at" TIMESTAMPTZ(3),
    "ended_by_user_id" UUID,
    "ended_reason" "assignment_ended_reason",
    "confirmed_at" TIMESTAMPTZ(3),
    "effort_estimate_hours" DECIMAL(8,2),
    "remaining_effort_hours" DECIMAL(8,2),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assignments_open_work_request_id_key" ON "assignments"("open_work_request_id");

-- CreateIndex
CREATE INDEX "assignments_user_id_status_ended_at_idx" ON "assignments"("user_id", "status", "ended_at");

-- CreateIndex
CREATE INDEX "assignments_task_id_status_ended_at_idx" ON "assignments"("task_id", "status", "ended_at");

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_ended_by_user_id_fkey" FOREIGN KEY ("ended_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_task_role_id_fkey" FOREIGN KEY ("task_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_replaces_assignment_id_fkey" FOREIGN KEY ("replaces_assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial unique theo ERD mục ràng buộc: một R hiệu lực, một Direct Pending, một replacement chờ cho mỗi assignment.
CREATE UNIQUE INDEX "assignments_active_responsible_key" ON "assignments"("task_id", "user_id")
  WHERE "status" = 'ACCEPTED' AND "ended_at" IS NULL;
CREATE UNIQUE INDEX "assignments_pending_direct_key" ON "assignments"("task_id", "user_id")
  WHERE "status" = 'PENDING_ACCEPTANCE' AND "source" = 'DIRECT' AND "ended_at" IS NULL;
CREATE UNIQUE INDEX "assignments_pending_replacement_key" ON "assignments"("replaces_assignment_id")
  WHERE "status" = 'PENDING_ACCEPTANCE' AND "ended_at" IS NULL;

-- Ràng buộc chỉ có trong SQL.
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_version_check" CHECK ("version" >= 1);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_effort_check" CHECK (
  ("effort_estimate_hours" IS NULL OR "effort_estimate_hours" >= 0)
  AND ("remaining_effort_hours" IS NULL OR "remaining_effort_hours" >= 0)
);
-- Kết thúc luôn có thời điểm và lý do; DECLINED chỉ đi cùng endedReason DECLINED.
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_ended_check" CHECK (
  ("ended_at" IS NULL) = ("ended_reason" IS NULL)
  AND ("status" = 'DECLINED') = ("ended_reason" IS NOT NULL AND "ended_reason" = 'DECLINED')
);
-- Đã phản hồi (Accepted/Declined) thì có respondedAt; lý do phản hồi chỉ có khi Decline.
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_response_check" CHECK (
  ("status" = 'PENDING_ACCEPTANCE') = ("responded_at" IS NULL)
  AND ("response_reason" IS NULL OR "status" = 'DECLINED')
);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_source_check" CHECK (
  ("source" = 'REPLACEMENT') = ("replaces_assignment_id" IS NOT NULL)
  AND ("source" = 'OPEN_WORK') = ("open_work_request_id" IS NOT NULL)
);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_confirmed_check" CHECK (
  "confirmed_at" IS NULL OR "status" = 'ACCEPTED'
);
