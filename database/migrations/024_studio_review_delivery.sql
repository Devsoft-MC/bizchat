-- Old approvals and paused campaigns never enqueue a delivery.
ALTER TABLE studio_post_destinations
  ADD COLUMN IF NOT EXISTS review_plan JSONB,
  ADD COLUMN IF NOT EXISTS ad_delivery JSONB,
  ADD COLUMN IF NOT EXISTS ad_next_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS studio_ads_due ON studio_post_destinations(ad_next_at)
  WHERE ad_next_at IS NOT NULL;
