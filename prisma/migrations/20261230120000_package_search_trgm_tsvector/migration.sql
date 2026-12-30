-- Full-text and fuzzy search on packages (title and description).
-- pg_trgm gives fuzzy matching and ILIKE index support.
-- searchVector gives ranked full-text matching on title and description.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "Package"
ADD COLUMN "searchVector" tsvector
GENERATED ALWAYS AS (
  to_tsvector(
    'simple',
    coalesce("title", '') || ' ' || coalesce("description", '')
  )
) STORED;

CREATE INDEX "Package_searchVector_idx"
ON "Package" USING GIN ("searchVector");

CREATE INDEX "Package_title_trgm_idx"
ON "Package" USING GIN ("title" gin_trgm_ops);

CREATE INDEX "Package_description_trgm_idx"
ON "Package" USING GIN ("description" gin_trgm_ops);
