CREATE TYPE "HostApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "HostApplicationDocumentType" AS ENUM (
  'PACRA_REGISTRATION',
  'TPIN_CERTIFICATE',
  'OPERATING_LICENSE',
  'INSURANCE',
  'OTHER'
);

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
  "status" "HostApplicationStatus" NOT NULL DEFAULT 'PENDING',
  "reviewNotes" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HostApplication_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HostApplicationDocument" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "type" "HostApplicationDocumentType" NOT NULL,
  "name" TEXT NOT NULL,
  "originalFileName" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HostApplicationDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HostApplicationDocument_size_check" CHECK ("size" > 0 AND "size" <= 10485760)
);

CREATE TABLE "HostApplicationLocation" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "district" TEXT,
  "province" TEXT,
  "country" TEXT NOT NULL DEFAULT 'Zambia',
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HostApplicationLocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HostApplicationLocation_latitude_check" CHECK ("latitude" IS NULL OR ("latitude" >= -90 AND "latitude" <= 90)),
  CONSTRAINT "HostApplicationLocation_longitude_check" CHECK ("longitude" IS NULL OR ("longitude" >= -180 AND "longitude" <= 180))
);

CREATE INDEX "HostApplication_applicantId_status_createdAt_idx"
  ON "HostApplication"("applicantId", "status", "createdAt");
CREATE INDEX "HostApplication_status_createdAt_idx"
  ON "HostApplication"("status", "createdAt");
CREATE INDEX "HostApplication_reviewedById_idx"
  ON "HostApplication"("reviewedById");
CREATE UNIQUE INDEX "HostApplication_one_pending_per_applicant_idx"
  ON "HostApplication"("applicantId") WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "HostApplicationDocument_applicationId_objectKey_key"
  ON "HostApplicationDocument"("applicationId", "objectKey");
CREATE INDEX "HostApplicationDocument_applicationId_type_idx"
  ON "HostApplicationDocument"("applicationId", "type");
CREATE INDEX "HostApplicationLocation_applicationId_idx"
  ON "HostApplicationLocation"("applicationId");
CREATE INDEX "HostApplicationLocation_province_district_idx"
  ON "HostApplicationLocation"("province", "district");

ALTER TABLE "HostApplication"
  ADD CONSTRAINT "HostApplication_applicantId_fkey"
  FOREIGN KEY ("applicantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HostApplication"
  ADD CONSTRAINT "HostApplication_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HostApplicationDocument"
  ADD CONSTRAINT "HostApplicationDocument_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "HostApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HostApplicationLocation"
  ADD CONSTRAINT "HostApplicationLocation_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "HostApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
