-- WP-026 (RACI, checklist, confirmation, Review): bảng task_raci_contacts, checklist_items theo ERD CWRM-11.
-- blockers tạo ở đây để guard submit-review đọc được blocker OPEN; API báo/resolve blocker thuộc WP-036. CHECK ở cuối file.

-- CreateEnum
CREATE TYPE "blocker_status" AS ENUM ('OPEN', 'RESOLVED');

-- CreateTable
CREATE TABLE "task_raci_contacts" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" VARCHAR(1) NOT NULL,
    "assigned_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "task_raci_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_items" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "is_done" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blockers" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "reported_by_user_id" UUID NOT NULL,
    "cause" TEXT NOT NULL,
    "impact" TEXT NOT NULL,
    "status" "blocker_status" NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_user_id" UUID,
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blockers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "task_raci_contacts_task_id_user_id_label_key" ON "task_raci_contacts"("task_id", "user_id", "label");

-- CreateIndex
CREATE INDEX "checklist_items_assignment_id_position_idx" ON "checklist_items"("assignment_id", "position");

-- CreateIndex
CREATE INDEX "blockers_task_id_status_idx" ON "blockers"("task_id", "status");

-- AddForeignKey
ALTER TABLE "task_raci_contacts" ADD CONSTRAINT "task_raci_contacts_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_raci_contacts" ADD CONSTRAINT "task_raci_contacts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_raci_contacts" ADD CONSTRAINT "task_raci_contacts_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blockers" ADD CONSTRAINT "blockers_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blockers" ADD CONSTRAINT "blockers_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blockers" ADD CONSTRAINT "blockers_reported_by_user_id_fkey" FOREIGN KEY ("reported_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blockers" ADD CONSTRAINT "blockers_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc chỉ có trong SQL.
ALTER TABLE "task_raci_contacts" ADD CONSTRAINT "task_raci_contacts_label_check" CHECK ("label" IN ('C', 'I'));
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_title_check" CHECK (char_length(btrim("title")) > 0);
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_position_check" CHECK ("position" >= 0);
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_version_check" CHECK ("version" >= 1);
ALTER TABLE "blockers" ADD CONSTRAINT "blockers_text_check" CHECK (
  char_length(btrim("cause")) > 0 AND char_length(btrim("impact")) > 0
);
-- RESOLVED thì có thời điểm và người resolve; OPEN thì chưa có.
ALTER TABLE "blockers" ADD CONSTRAINT "blockers_resolution_check" CHECK (
  ("status" = 'OPEN') = ("resolved_at" IS NULL)
  AND ("resolved_at" IS NULL) = ("resolved_by_user_id" IS NULL)
);
