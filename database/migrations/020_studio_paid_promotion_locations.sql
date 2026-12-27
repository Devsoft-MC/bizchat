ALTER TABLE studio_paid_promotion_briefs
  ADD COLUMN IF NOT EXISTS ad_account_id TEXT,
  ADD COLUMN IF NOT EXISTS location_key TEXT,
  ADD COLUMN IF NOT EXISTS location_type TEXT,
  ADD COLUMN IF NOT EXISTS location_name TEXT,
  ADD COLUMN IF NOT EXISTS location_country_code CHAR(2),
  ADD COLUMN IF NOT EXISTS location_country_name TEXT,
  ADD COLUMN IF NOT EXISTS location_region TEXT;

ALTER TABLE studio_paid_promotion_briefs
  DROP CONSTRAINT IF EXISTS studio_paid_promotion_briefs_ad_account_fkey;

ALTER TABLE studio_paid_promotion_briefs
  DROP CONSTRAINT IF EXISTS studio_paid_promotion_briefs_location_fields_check;
ALTER TABLE studio_paid_promotion_briefs
  ADD CONSTRAINT studio_paid_promotion_briefs_location_fields_check CHECK (
    (ad_account_id IS NULL AND location_key IS NULL AND location_type IS NULL AND location_name IS NULL
      AND location_country_code IS NULL AND location_country_name IS NULL AND location_region IS NULL)
    OR
    (ad_account_id IS NOT NULL AND location_key IS NOT NULL AND location_type IS NOT NULL
      AND location_type IN ('city', 'region') AND location_name IS NOT NULL
      AND location_country_code IS NOT NULL AND location_country_code ~ '^[A-Z]{2}$'
      AND location_country_name IS NOT NULL)
  );
