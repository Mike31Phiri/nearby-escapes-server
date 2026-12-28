BEGIN;

ALTER TABLE "Experience"
RENAME COLUMN "description" TO "overview";

ALTER TABLE "Experience"
ADD COLUMN "additionalInfo" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "exclusions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "inclusions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "itinerary" JSONB;

UPDATE "Experience" AS experience
SET
  "exclusions" = COALESCE(experience."whatsNotIncluded", ARRAY[]::TEXT[]),
  "additionalInfo" =
    COALESCE(experience."whatToBring", ARRAY[]::TEXT[]) ||
    COALESCE(experience."whatNotToBring", ARRAY[]::TEXT[]) ||
    COALESCE(experience."importantInformation", ARRAY[]::TEXT[]) ||
    COALESCE(experience."notSuitableFor", ARRAY[]::TEXT[]),
  "inclusions" = COALESCE((
    SELECT array_agg(inclusion."item" ORDER BY inclusion."id")
    FROM "ExperienceInclusion" AS inclusion
    WHERE inclusion."experienceId" = experience."id"
  ), ARRAY[]::TEXT[]);

ALTER TABLE "Experience"
DROP COLUMN "whatsNotIncluded",
DROP COLUMN "whatToBring",
DROP COLUMN "whatNotToBring",
DROP COLUMN "importantInformation",
DROP COLUMN "notSuitableFor";

ALTER TABLE "ExperienceInclusion"
DROP CONSTRAINT "ExperienceInclusion_experienceId_fkey";

DROP TABLE "ExperienceInclusion";

COMMIT;
