DELETE FROM "PackageInvoice";
DELETE FROM "PackagePayment";
DELETE FROM "PackageBooking";
DELETE FROM "PackageInclusion";
DELETE FROM "Package";

ALTER TABLE "Package" ADD COLUMN "listingId" TEXT NOT NULL;

CREATE TABLE "PackageType" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "type" "PackageInclusionType" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PackageType_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PackageInventory" (
    "id" TEXT NOT NULL,
    "packageTypeId" TEXT NOT NULL,
    "date" DATE,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "price" INTEGER,
    "currency" TEXT NOT NOT NULL DEFAULT 'ZMW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PackageInventory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Package_listingId_idx" ON "Package"("listingId");
CREATE INDEX "PackageType_packageId_idx" ON "PackageType"("packageId");
CREATE INDEX "PackageType_type_idx" ON "PackageType"("type");
CREATE INDEX "PackageInventory_packageTypeId_date_idx" ON "PackageInventory"("packageTypeId", "date");

ALTER TABLE "Package"
ADD CONSTRAINT "Package_listingId_fkey"
FOREIGN KEY ("listingId") REFERENCES "listings"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PackageType"
ADD CONSTRAINT "PackageType_packageId_fkey"
FOREIGN KEY ("packageId") REFERENCES "Package"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PackageInventory"
ADD CONSTRAINT "PackageInventory_packageTypeId_fkey"
FOREIGN KEY ("packageTypeId") REFERENCES "PackageType"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
