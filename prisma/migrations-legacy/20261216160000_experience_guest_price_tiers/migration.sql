CREATE TABLE "ExperiencePriceTier" (
    "id" TEXT NOT NULL,
    "experienceId" TEXT NOT NULL,
    "minGuests" INTEGER NOT NULL,
    "rate" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExperiencePriceTier_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExperiencePriceTier_minGuests_check" CHECK ("minGuests" >= 2),
    CONSTRAINT "ExperiencePriceTier_rate_check" CHECK ("rate" >= 0)
);

CREATE UNIQUE INDEX "ExperiencePriceTier_experienceId_minGuests_key"
ON "ExperiencePriceTier"("experienceId", "minGuests");

ALTER TABLE "ExperiencePriceTier"
ADD CONSTRAINT "ExperiencePriceTier_experienceId_fkey"
FOREIGN KEY ("experienceId") REFERENCES "Experience"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExperienceBooking"
ADD COLUMN "ratePerGuest" INTEGER NOT NULL DEFAULT 0;
