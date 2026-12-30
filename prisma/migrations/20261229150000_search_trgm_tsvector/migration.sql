-- Full-text and fuzzy search on listings.
-- pg_trgm gives fuzzy matching and ILIKE index support.
-- searchVector gives ranked full-text matching on title and city.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "listings"
ADD COLUMN "searchVector" tsvector
GENERATED ALWAYS AS (
  to_tsvector(
    'simple',
    coalesce("title", '') || ' ' || coalesce("city", '')
  )
) STORED;

CREATE INDEX "listings_searchVector_idx"
ON "listings" USING GIN ("searchVector");

CREATE INDEX "listings_title_trgm_idx"
ON "listings" USING GIN ("title" gin_trgm_ops);

CREATE INDEX "listings_city_trgm_idx"
ON "listings" USING GIN ("city" gin_trgm_ops);
