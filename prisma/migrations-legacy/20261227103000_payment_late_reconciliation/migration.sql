-- Late payment reconciliation and failed payment status.

ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'FAILED';

CREATE TYPE "PaymentReconciliation" AS ENUM ('NONE', 'RECONCILING', 'LATE_UNMATCHED', 'RECONCILED');

ALTER TABLE "Payment" ADD COLUMN "originalBookingId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "reconciliationStatus" "PaymentReconciliation" NOT NULL DEFAULT 'NONE';
ALTER TABLE "Payment" ADD COLUMN "reconciledAt" TIMESTAMP(3);
ALTER TABLE "Payment" ADD COLUMN "reconciledBy" TEXT;

-- A late payment has no booking until an admin rebooks it.
ALTER TABLE "Payment" ALTER COLUMN "bookingId" DROP NOT NULL;

CREATE INDEX "Payment_reconciliationStatus_idx" ON "Payment"("reconciliationStatus");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_originalBookingId_fkey"
  FOREIGN KEY ("originalBookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
