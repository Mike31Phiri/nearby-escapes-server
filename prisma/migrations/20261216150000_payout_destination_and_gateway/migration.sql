ALTER TABLE "Payout"
ADD COLUMN "destinationDetails" JSONB,
ADD COLUMN "providerRef" TEXT,
ADD COLUMN "providerDetails" JSONB,
ADD COLUMN "requestedAt" TIMESTAMP(3);
