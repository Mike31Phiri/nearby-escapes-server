ALTER TABLE "listings"
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION;

UPDATE "listings"
SET "latitude" = CASE
  WHEN jsonb_typeof("draftData"->'latitude') = 'number'
    AND ("draftData"->>'latitude')::DOUBLE PRECISION BETWEEN -90 AND 90
    THEN ("draftData"->>'latitude')::DOUBLE PRECISION
  ELSE NULL
END,
"longitude" = CASE
  WHEN jsonb_typeof("draftData"->'longitude') = 'number'
    AND ("draftData"->>'longitude')::DOUBLE PRECISION BETWEEN -180 AND 180
    THEN ("draftData"->>'longitude')::DOUBLE PRECISION
  ELSE NULL
END
WHERE "draftData" IS NOT NULL;

ALTER TABLE "listings"
  ADD CONSTRAINT "listings_latitude_range_check"
    CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "listings_longitude_range_check"
    CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180);
