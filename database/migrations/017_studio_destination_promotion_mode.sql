ALTER TABLE studio_post_destinations
  ADD COLUMN IF NOT EXISTS promotion_mode TEXT NOT NULL DEFAULT 'organic'
    CHECK (promotion_mode IN ('organic', 'paid'));