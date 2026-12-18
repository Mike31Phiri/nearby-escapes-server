-- Remove the host application workflow and its stored application records.
DELETE FROM "ActivityLog" WHERE "type" = 'HOST_APPLICATION';
DROP TABLE IF EXISTS "HostApplicationDocument" CASCADE;
DROP TABLE IF EXISTS "HostApplicationLocation" CASCADE;
DROP TABLE IF EXISTS "HostApplication" CASCADE;
DROP TYPE IF EXISTS "HostApplicationDocumentType";
DROP TYPE IF EXISTS "HostApplicationStatus";

-- Replace GUEST with CUSTOMER and migrate existing customer accounts.
CREATE TYPE "Role_new" AS ENUM ('CUSTOMER', 'HOST', 'ADMIN', 'SUPER_ADMIN');
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User"
  ALTER COLUMN "role" TYPE "Role_new"
  USING (
    CASE "role"::text
      WHEN 'GUEST' THEN 'CUSTOMER'
      ELSE "role"::text
    END
  )::"Role_new";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'CUSTOMER';
DROP TYPE "Role";
ALTER TYPE "Role_new" RENAME TO "Role";
