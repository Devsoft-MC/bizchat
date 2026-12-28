-- Preserve Meta IDs for reconciliation even if Studio's source post is removed.
CREATE TABLE IF NOT EXISTS studio_paid_promotion_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  destination_id UUID NOT NULL,
  approval_id UUID NOT NULL,
  requested_by UUID NOT NULL,
  ad_account_id TEXT NOT NULL CHECK (ad_account_id ~ '^[0-9]{1,40}$'),
  story_id TEXT NOT NULL CHECK (story_id ~ '^[0-9]{1,40}_[0-9]{1,40}$'),
  approved_snapshot JSONB NOT NULL CHECK (jsonb_typeof(approved_snapshot) = 'object'),
  state TEXT NOT NULL DEFAULT 'creating' CHECK (state IN ('creating', 'created_paused', 'needs_review')),
  campaign_id TEXT,
  ad_set_id TEXT,
  creative_id TEXT,
  ad_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, destination_id),
  CHECK (state <> 'created_paused' OR
    (campaign_id IS NOT NULL AND ad_set_id IS NOT NULL AND creative_id IS NOT NULL AND ad_id IS NOT NULL))
);
