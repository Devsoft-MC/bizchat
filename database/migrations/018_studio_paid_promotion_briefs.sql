CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_destinations_company_id_id
  ON studio_post_destinations (company_id, id);

CREATE TABLE IF NOT EXISTS studio_paid_promotion_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  destination_id UUID NOT NULL,
  objective TEXT NOT NULL CHECK (objective IN ('awareness', 'traffic', 'engagement', 'leads', 'sales')),
  country_code TEXT NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  area_name TEXT NOT NULL CHECK (char_length(area_name) BETWEEN 1 AND 120),
  radius_km INTEGER CHECK (radius_km BETWEEN 1 AND 80),
  budget_minor BIGINT NOT NULL CHECK (budget_minor BETWEEN 100 AND 5000000000),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD', 'GBP', 'EUR')),
  call_to_action TEXT NOT NULL CHECK (call_to_action IN ('learn_more', 'shop_now', 'sign_up', 'contact_us', 'send_message')),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, destination_id),
  FOREIGN KEY (company_id, destination_id)
    REFERENCES studio_post_destinations(company_id, id) ON DELETE CASCADE,
  CHECK (ends_at > starts_at)
);

ALTER TABLE studio_paid_promotion_briefs
  DROP CONSTRAINT IF EXISTS studio_paid_promotion_briefs_currency_check;
ALTER TABLE studio_paid_promotion_briefs
  ADD CONSTRAINT studio_paid_promotion_briefs_currency_check
    CHECK (currency IN ('INR', 'USD', 'GBP', 'EUR'));

CREATE INDEX IF NOT EXISTS idx_studio_paid_promotion_briefs_company_updated
  ON studio_paid_promotion_briefs (company_id, updated_at DESC);