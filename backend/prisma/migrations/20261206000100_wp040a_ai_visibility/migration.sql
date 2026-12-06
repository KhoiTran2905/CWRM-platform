-- Legacy assistant rows have no authorization proof and are masked on reads.
ALTER TABLE "ai_messages" ADD COLUMN "visibility_keys" JSONB;
