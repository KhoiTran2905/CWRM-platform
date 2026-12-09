-- CreateTable
CREATE TABLE "progress_updates" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "progress" SMALLINT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "progress_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_comments" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "task_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_updates" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "assignment_id" UUID,
    "content" TEXT NOT NULL,
    "output_url" TEXT,
    "content_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "work_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_dependencies" (
    "id" UUID NOT NULL,
    "predecessor_task_id" UUID NOT NULL,
    "successor_task_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "task_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blocked_periods" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "ended_by_user_id" UUID,
    "end_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blocked_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "progress_updates_task_id_created_at_idx" ON "progress_updates"("task_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "task_comments_task_id_created_at_idx" ON "task_comments"("task_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "work_updates_task_id_created_at_idx" ON "work_updates"("task_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "work_updates_task_id_author_user_id_created_at_idx" ON "work_updates"("task_id", "author_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "task_dependencies_successor_task_id_idx" ON "task_dependencies"("successor_task_id");

-- CreateIndex
CREATE UNIQUE INDEX "task_dependencies_predecessor_task_id_successor_task_id_key" ON "task_dependencies"("predecessor_task_id", "successor_task_id");

-- CreateIndex
CREATE INDEX "blocked_periods_task_id_started_at_ended_at_idx" ON "blocked_periods"("task_id", "started_at", "ended_at");

-- AddForeignKey
ALTER TABLE "progress_updates" ADD CONSTRAINT "progress_updates_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "progress_updates" ADD CONSTRAINT "progress_updates_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_predecessor_task_id_fkey" FOREIGN KEY ("predecessor_task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_successor_task_id_fkey" FOREIGN KEY ("successor_task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_ended_by_user_id_fkey" FOREIGN KEY ("ended_by_user_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ràng buộc chỉ có trong SQL.
ALTER TABLE "progress_updates" ADD CONSTRAINT "progress_updates_progress_check" CHECK ("progress" BETWEEN 0 AND 100);
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_body_check" CHECK (char_length(btrim("body")) > 0);
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_content_check" CHECK (char_length(btrim("content")) > 0);
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_content_hash_check" CHECK (char_length("content_hash") = 64);
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_not_self_check" CHECK ("predecessor_task_id" <> "successor_task_id");
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_reason_check" CHECK (char_length(btrim("reason")) > 0);
-- Đợt BLOCKED đã kết thúc thì có thời điểm và người kết thúc; đợt đang mở thì chưa có.
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_end_check" CHECK (
  ("ended_at" IS NULL) = ("ended_by_user_id" IS NULL)
  AND ("ended_at" IS NULL OR "ended_at" >= "started_at")
);
-- Mỗi task có tối đa một đợt BLOCKED đang mở.
CREATE UNIQUE INDEX "blocked_periods_one_open_per_task" ON "blocked_periods"("task_id") WHERE "ended_at" IS NULL;
