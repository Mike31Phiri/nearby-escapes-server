-- DropForeignKey
ALTER TABLE "ExperienceInclusion" DROP CONSTRAINT "ExperienceInclusion_experienceId_fkey";

-- AlterTable
ALTER TABLE "Experience" DROP COLUMN "description",
DROP COLUMN "importantInformation",
DROP COLUMN "notSuitableFor",
DROP COLUMN "whatNotToBring",
DROP COLUMN "whatToBring",
DROP COLUMN "whatsNotIncluded",
ADD COLUMN     "additionalInfo" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "exclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "inclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "itinerary" JSONB,
ADD COLUMN     "overview" TEXT;

-- DropTable
DROP TABLE "ExperienceInclusion";
