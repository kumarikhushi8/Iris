-- Every change here is safe to apply while the previous version is still running.

-- Disconnecting a repo keeps its history (the audit trail) instead of deleting it.
ALTER TABLE "repos" ADD COLUMN "disconnected_at" TIMESTAMP(3);

-- Needed to diagnose the same build again when a reviewer asks for changes.
ALTER TABLE "builds" ADD COLUMN "github_run_id" TEXT,
ADD COLUMN "pull_request_number" INTEGER;

ALTER TABLE "diagnoses" ADD COLUMN "log_excerpt" TEXT,
ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- One row per decision: a fix sent back for changes gets a new approval, and the old decision stays.
DROP INDEX "approvals_diagnosis_id_key";
ALTER TABLE "approvals" ADD COLUMN "note" TEXT,
ADD COLUMN "decided_diff" TEXT,
ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "approvals_diagnosis_id_idx" ON "approvals"("diagnosis_id");

-- Accuracy over time.
CREATE TABLE "evaluation_runs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "matched" INTEGER NOT NULL,
    "ran_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "evaluation_runs_user_id_ran_at_idx" ON "evaluation_runs"("user_id", "ran_at");
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
