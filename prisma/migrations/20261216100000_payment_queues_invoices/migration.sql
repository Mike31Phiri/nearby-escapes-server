ALTER TABLE "Payment"
ADD COLUMN "method" TEXT,
ADD COLUMN "providerDetails" JSONB,
ADD COLUMN "paidAt" TIMESTAMP(3);

CREATE TABLE "Invoice" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerId" TEXT,
  "invoiceNumber" TEXT,
  "invoiceUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'GENERATED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invoice_bookingId_key" ON "Invoice"("bookingId");
CREATE INDEX "Invoice_provider_invoiceNumber_idx" ON "Invoice"("provider", "invoiceNumber");

ALTER TABLE "Invoice"
ADD CONSTRAINT "Invoice_bookingId_fkey"
FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
