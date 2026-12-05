-- WP-015B (Milestone API): trạng thái xác nhận và version của milestone theo ERD CWRM-11.
-- READY không lưu, được suy ra khi đọc; chỉ lưu OPEN/COMPLETED và các mốc xác nhận.

-- CreateEnum
CREATE TYPE "milestone_status" AS ENUM ('OPEN', 'COMPLETED');

-- AlterTable
ALTER TABLE "milestones"
ADD COLUMN     "status" "milestone_status" NOT NULL DEFAULT 'OPEN',
ADD COLUMN     "confirmed_at" TIMESTAMPTZ(3),
ADD COLUMN     "confirmed_by_user_id" UUID,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_confirmed_by_user_id_fkey" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ràng buộc chỉ có trong SQL: COMPLETED đi cùng đủ mốc xác nhận, OPEN thì không có mốc nào.
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_confirmation_check" CHECK (
  ("status" = 'COMPLETED') = ("confirmed_at" IS NOT NULL)
  AND ("confirmed_at" IS NULL) = ("confirmed_by_user_id" IS NULL)
);
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_version_check" CHECK ("version" >= 1);
