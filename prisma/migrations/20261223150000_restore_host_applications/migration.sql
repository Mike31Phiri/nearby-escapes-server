CREATE TYPE "HostApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "HostApplication" (
  "id" TEXT NOT NULL,
  "applicantId" TEXT NOT NULL,
  "businessName" TEXT NOT NULL,
  "businessType" TEXT NOT NULL,
  "businessRegistrationNumber" TEXT,
  "taxIdentificationNumber" TEXT,
  "registeredAddress" TEXT NOT NULL,
  "contactPhone" TEXT,
  "businessDescription" TEXT,
  "locations" JSONB,
  "documents" JSONB,
  "status" "HostApplicationStatus" NOT NULL DEFAULT 'PENDING',
  "reviewNotes" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HostApplication_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HostApplication_applicantId_status_createdAt_idx"
  ON "HostApplication"("applicantId", "status", "createdAt");
CREATE INDEX "HostApplication_status_createdAt_idx"
  ON "HostApplication"("status", "createdAt");
CREATE INDEX "HostApplication_reviewedById_idx"
  ON "HostApplication"("reviewedById");
CREATE UNIQUE INDEX "HostApplication_one_pending_per_applicant_idx"
  ON "HostApplication"("applicantId") WHERE "status" = 'PENDING';

ALTER TABLE "HostApplication"
  ADD CONSTRAINT "HostApplication_applicantId_fkey"
  FOREIGN KEY ("applicantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HostApplication"
  ADD CONSTRAINT "HostApplication_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
