ALTER TABLE "Invoice"
ADD COLUMN "verifiedAt" TIMESTAMP(3),
ADD COLUMN "verifiedByHostId" TEXT;
