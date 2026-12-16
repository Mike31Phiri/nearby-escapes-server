CREATE TYPE "PackageStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'INACTIVE');
CREATE TYPE "PackageInclusionType" AS ENUM ('STAY', 'EXPERIENCE', 'TRANSPORT');

CREATE TABLE "Package" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "overview" TEXT,
    "imageUrl" TEXT,
    "pricePerGuest" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ZMW',
    "status" "PackageStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "Package_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Package_pricePerGuest_check" CHECK ("pricePerGuest" >= 0)
);

CREATE TABLE "PackageInclusion" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "type" "PackageInclusionType" NOT NULL,
    "stayId" TEXT,
    "experienceId" TEXT,
    "experienceSlotId" TEXT,
    "transportId" TEXT,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "dayOffset" INTEGER NOT NULL DEFAULT 0,
    "nights" INTEGER,
    "units" INTEGER NOT NULL DEFAULT 1,
    "maxGuestsPerUnit" INTEGER,
    "hostPayoutPerGuest" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackageInclusion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PackageInclusion_schedule_check" CHECK (
      "dayOffset" >= 0 AND "units" >= 1 AND "hostPayoutPerGuest" >= 0
    ),
    CONSTRAINT "PackageInclusion_unit_type_check" CHECK (
      ("type" = 'STAY' AND "stayId" IS NOT NULL AND "experienceId" IS NULL AND "experienceSlotId" IS NULL AND "transportId" IS NULL AND "nights" >= 1 AND "maxGuestsPerUnit" >= 1)
      OR
      ("type" = 'EXPERIENCE' AND "stayId" IS NULL AND "experienceId" IS NOT NULL AND "experienceSlotId" IS NOT NULL AND "transportId" IS NULL AND "nights" IS NULL)
      OR
      ("type" = 'TRANSPORT' AND "stayId" IS NULL AND "experienceId" IS NULL AND "experienceSlotId" IS NULL AND "transportId" IS NOT NULL AND "nights" IS NULL)
    )
);

CREATE TABLE "PackageBooking" (
    "id" TEXT NOT NULL,
    "bookingRef" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "guests" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ZMW',
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING',
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "expiresAt" TIMESTAMP(3),
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackageBooking_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PackageBooking_count_amount_check" CHECK ("guests" > 0 AND "amount" >= 0)
);

CREATE TABLE "PackagePayment" (
    "id" TEXT NOT NULL,
    "packageBookingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "provider" TEXT,
    "providerRef" TEXT,
    "method" TEXT,
    "providerDetails" JSONB,
    "paidAt" TIMESTAMP(3),
    "receiptUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackagePayment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PackagePayment_amount_check" CHECK ("amount" >= 0)
);

CREATE TABLE "PackageInvoice" (
    "id" TEXT NOT NULL,
    "packageBookingId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerId" TEXT,
    "invoiceNumber" TEXT,
    "invoiceUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'GENERATED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackageInvoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Package_slug_key" ON "Package"("slug");
CREATE INDEX "Package_status_deletedAt_publishedAt_idx" ON "Package"("status", "deletedAt", "publishedAt");
CREATE INDEX "PackageInclusion_packageId_sortOrder_idx" ON "PackageInclusion"("packageId", "sortOrder");
CREATE INDEX "PackageInclusion_propertyId_idx" ON "PackageInclusion"("propertyId");
CREATE INDEX "PackageInclusion_stayId_idx" ON "PackageInclusion"("stayId");
CREATE INDEX "PackageInclusion_experienceId_experienceSlotId_idx" ON "PackageInclusion"("experienceId", "experienceSlotId");
CREATE INDEX "PackageInclusion_transportId_idx" ON "PackageInclusion"("transportId");
CREATE UNIQUE INDEX "PackageBooking_bookingRef_key" ON "PackageBooking"("bookingRef");
CREATE INDEX "PackageBooking_guestId_status_createdAt_idx" ON "PackageBooking"("guestId", "status", "createdAt");
CREATE INDEX "PackageBooking_packageId_status_idx" ON "PackageBooking"("packageId", "status");
CREATE INDEX "PackageBooking_status_expiresAt_idx" ON "PackageBooking"("status", "expiresAt");
CREATE UNIQUE INDEX "PackagePayment_packageBookingId_key" ON "PackagePayment"("packageBookingId");
CREATE INDEX "PackagePayment_providerRef_idx" ON "PackagePayment"("providerRef");
CREATE UNIQUE INDEX "PackageInvoice_packageBookingId_key" ON "PackageInvoice"("packageBookingId");
CREATE INDEX "PackageInvoice_provider_invoiceNumber_idx" ON "PackageInvoice"("provider", "invoiceNumber");

ALTER TABLE "Package" ADD CONSTRAINT "Package_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageInclusion" ADD CONSTRAINT "PackageInclusion_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PackageInclusion" ADD CONSTRAINT "PackageInclusion_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageInclusion" ADD CONSTRAINT "PackageInclusion_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "Stay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageInclusion" ADD CONSTRAINT "PackageInclusion_experienceId_fkey" FOREIGN KEY ("experienceId") REFERENCES "Experience"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageInclusion" ADD CONSTRAINT "PackageInclusion_experienceSlotId_fkey" FOREIGN KEY ("experienceSlotId") REFERENCES "ExperienceSlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageInclusion" ADD CONSTRAINT "PackageInclusion_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "Transport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageBooking" ADD CONSTRAINT "PackageBooking_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageBooking" ADD CONSTRAINT "PackageBooking_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackagePayment" ADD CONSTRAINT "PackagePayment_packageBookingId_fkey" FOREIGN KEY ("packageBookingId") REFERENCES "PackageBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PackagePayment" ADD CONSTRAINT "PackagePayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackageInvoice" ADD CONSTRAINT "PackageInvoice_packageBookingId_fkey" FOREIGN KEY ("packageBookingId") REFERENCES "PackageBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking"
  ADD COLUMN "packageBookingId" TEXT,
  ADD COLUMN "packageInclusionId" TEXT,
  ADD COLUMN "packageInvoiceVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "packageInvoiceVerifiedByHostId" TEXT;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_packageBookingId_fkey" FOREIGN KEY ("packageBookingId") REFERENCES "PackageBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_packageInclusionId_fkey" FOREIGN KEY ("packageInclusionId") REFERENCES "PackageInclusion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Booking_packageBookingId_status_idx" ON "Booking"("packageBookingId", "status");

ALTER TABLE "StayBooking" ADD COLUMN "units" INTEGER NOT NULL DEFAULT 1;
