-- Per-student, per-month fine exemptions.
-- Keeps the live Pay Now fine quote and the nightly fine cron from charging
-- a fine for a waived (fee type, billing month).
CREATE TABLE IF NOT EXISTS "FineWaiver" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "billingMonth" TEXT NOT NULL,
  "feeType" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FineWaiver_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FineWaiver_studentId_fkey" FOREIGN KEY ("studentId")
    REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "FineWaiver_studentId_billingMonth_feeType_key"
  ON "FineWaiver"("studentId", "billingMonth", "feeType");

CREATE INDEX IF NOT EXISTS "FineWaiver_billingMonth_idx"
  ON "FineWaiver"("billingMonth");
