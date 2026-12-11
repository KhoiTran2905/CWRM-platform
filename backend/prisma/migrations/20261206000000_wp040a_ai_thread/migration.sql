CREATE TYPE "ai_message_role" AS ENUM ('USER', 'ASSISTANT');
CREATE TYPE "ai_message_status" AS ENUM ('SUCCESS', 'FAILED');

CREATE TABLE "ai_threads" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_message_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "processing_started_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ai_threads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_messages" (
    "id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "client_message_id" UUID NOT NULL,
    "turn_version" INTEGER NOT NULL,
    "role" "ai_message_role" NOT NULL,
    "content" TEXT NOT NULL,
    "status" "ai_message_status",
    "error_code" VARCHAR(80),
    "retryable" BOOLEAN,
    "result_message_count" INTEGER,
    "context_fingerprint" CHAR(64),
    "evidence_refs" JSONB NOT NULL DEFAULT '[]',
    "suggestions" JSONB NOT NULL DEFAULT '[]',
    "context" JSONB,
    "provider" VARCHAR(120),
    "model" VARCHAR(160),
    "latency_ms" INTEGER,
    "usage" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_messages_role_status_check" CHECK (
        ("role" = 'USER' AND "status" IS NULL AND "error_code" IS NULL AND "retryable" IS NULL)
        OR ("role" = 'ASSISTANT' AND "status" IS NOT NULL AND (
            ("status" = 'SUCCESS' AND "error_code" IS NULL AND "retryable" IS NULL)
            OR ("status" = 'FAILED' AND "error_code" IS NOT NULL AND "retryable" IS NOT NULL)
        ))
    )
);

CREATE INDEX "ai_threads_expires_at_idx" ON "ai_threads"("expires_at");
CREATE UNIQUE INDEX "ai_threads_workspace_id_task_id_user_id_key" ON "ai_threads"("workspace_id", "task_id", "user_id");
CREATE INDEX "ai_messages_thread_id_created_at_idx" ON "ai_messages"("thread_id", "created_at");
CREATE UNIQUE INDEX "ai_messages_thread_id_client_message_id_role_key" ON "ai_messages"("thread_id", "client_message_id", "role");

ALTER TABLE "ai_threads" ADD CONSTRAINT "ai_threads_workspace_id_fkey" FOREIGN KEY ("workspace_id")
    REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_threads" ADD CONSTRAINT "ai_threads_task_id_fkey" FOREIGN KEY ("task_id")
    REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_threads" ADD CONSTRAINT "ai_threads_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_thread_id_fkey" FOREIGN KEY ("thread_id")
    REFERENCES "ai_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
