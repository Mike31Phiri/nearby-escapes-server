ALTER TABLE "ActivityLog" RENAME COLUMN "userId" TO "actorId";
ALTER TABLE "ActivityLog" ADD COLUMN "initialValue" JSONB;
ALTER TABLE "ActivityLog" ADD COLUMN "newValue" JSONB;
