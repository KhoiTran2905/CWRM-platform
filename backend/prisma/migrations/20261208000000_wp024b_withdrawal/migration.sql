-- WP-024B (Withdrawal và replacement): bảng withdrawal_requests theo ERD CWRM-11.
-- Replacement dùng cột assignments.replaces_assignment_id và partial unique đã có từ WP-024A. Partial unique và CHECK ở cuối file.


-- CreateEnum
CREATE TYPE "withdrawal_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "withdrawal_requests" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "withdrawal_status" NOT NULL,
    "decided_by_user_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "withdrawal_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "withdrawal_requests_assignment_id_status_idx" ON "withdrawal_requests"("assignment_id", "status");

-- AddForeignKey
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Mỗi assignment tối đa một yêu cầu rút việc PENDING.
CREATE UNIQUE INDEX "withdrawal_requests_pending_key" ON "withdrawal_requests"("assignment_id")
  WHERE "status" = 'PENDING';

-- Ràng buộc chỉ có trong SQL: đã xử lý thì có người và thời điểm; từ chối thì có lý do; lý do gửi không rỗng.
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_version_check" CHECK ("version" >= 1);
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_reason_check" CHECK (char_length(btrim("reason")) > 0);
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_decision_check" CHECK (
  ("status" = 'PENDING') = ("decided_at" IS NULL)
  AND ("decided_at" IS NULL) = ("decided_by_user_id" IS NULL)
  AND ("status" <> 'REJECTED' OR "decision_reason" IS NOT NULL)
);
