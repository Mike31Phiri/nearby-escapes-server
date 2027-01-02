-- Listing image URLs. The server writes this array only after S3 accepts the file.
ALTER TABLE "listings" ADD COLUMN "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
