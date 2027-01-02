-- Notification SSE delivery marker. A row is sent once and then marked.
ALTER TABLE "Notification" ADD COLUMN "deliveredAt" TIMESTAMP(3);
CREATE INDEX "Notification_userId_deliveredAt_idx" ON "Notification"("userId", "deliveredAt");

-- Receipt job row. The receipt worker writes it before processing, uploads the
-- PDF to S3, then marks it AVAILABLE or FAILED. The email cron sends it once.
CREATE TYPE "ReceiptStatus" AS ENUM ('PENDING', 'PROCESSING', 'AVAILABLE', 'FAILED');

CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "packageBookingId" TEXT,
    "receiptNo" TEXT NOT NULL,
    "bookingRef" TEXT NOT NULL,
    "recipientEmail" TEXT,
    "recipientName" TEXT,
    "subject" TEXT,
    "filename" TEXT,
    "html" TEXT,
    "s3Key" TEXT,
    "s3Url" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "emailedAt" TIMESTAMP(3),
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "emailLastError" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Receipt_bookingId_key" ON "Receipt"("bookingId");
CREATE UNIQUE INDEX "Receipt_packageBookingId_key" ON "Receipt"("packageBookingId");
CREATE INDEX "Receipt_status_emailedAt_idx" ON "Receipt"("status", "emailedAt");
CREATE INDEX "Receipt_bookingRef_idx" ON "Receipt"("bookingRef");

ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_packageBookingId_fkey" FOREIGN KEY ("packageBookingId") REFERENCES "PackageBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
