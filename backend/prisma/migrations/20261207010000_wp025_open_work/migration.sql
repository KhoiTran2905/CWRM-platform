-- WP-025 (Open Work API): bảng open_work_requests theo ERD CWRM-11 và FK từ assignments.open_work_request_id.
-- Request Pending không giữ slot. Partial unique và CHECK ở cuối file.

-- CreateEnum
CREATE TYPE "open_work_request_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "open_work_decision_reason" AS ENUM ('FILLED', 'MANAGER_CLOSED', 'MANAGER_REJECTED');

-- CreateTable
CREATE TABLE "open_work_requests" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "requester_user_id" UUID NOT NULL,
    "status" "open_work_request_status" NOT NULL,
    "reason" TEXT,
    "decision_reason_code" "open_work_decision_reason",
    "decision_reason" TEXT,
    "decided_by_user_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "withdrawn_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "open_work_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "open_work_requests_task_id_status_idx" ON "open_work_requests"("task_id", "status");

-- CreateIndex
CREATE INDEX "open_work_requests_requester_user_id_status_idx" ON "open_work_requests"("requester_user_id", "status");

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_open_work_request_id_fkey" FOREIGN KEY ("open_work_request_id") REFERENCES "open_work_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "open_work_requests" ADD CONSTRAINT "open_work_requests_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "open_work_requests" ADD CONSTRAINT "open_work_requests_requester_user_id_fkey" FOREIGN KEY ("requester_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "open_work_requests" ADD CONSTRAINT "open_work_requests_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Mỗi người tối đa một request PENDING trên một task.
CREATE UNIQUE INDEX "open_work_requests_pending_key" ON "open_work_requests"("task_id", "requester_user_id")
  WHERE "status" = 'PENDING';

-- Ràng buộc chỉ có trong SQL: đã quyết định thì có người và thời điểm; rút thì có withdrawn_at; mã lý do theo status.
ALTER TABLE "open_work_requests" ADD CONSTRAINT "open_work_requests_decision_check" CHECK (
  ("status" IN ('APPROVED', 'REJECTED')) = ("decided_at" IS NOT NULL)
  AND ("decided_at" IS NULL OR "decided_by_user_id" IS NOT NULL OR "decision_reason_code" = 'FILLED')
  AND ("status" = 'WITHDRAWN') = ("withdrawn_at" IS NOT NULL)
  AND ("status" = 'REJECTED') = ("decision_reason_code" IS NOT NULL)
);
