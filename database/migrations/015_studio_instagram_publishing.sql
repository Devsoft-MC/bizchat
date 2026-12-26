BEGIN;

-- One approved provider connection per social account. The token is encrypted by the API.
CREATE TABLE IF NOT EXISTS studio_social_connections (
  company_id UUID NOT NULL,
  account_id UUID NOT NULL,
  provider_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  token_encrypted TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired')),
  connected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  provider_business_id TEXT,
  provider_config_id TEXT,
  PRIMARY KEY (company_id, account_id),
  FOREIGN KEY (company_id, account_id) REFERENCES studio_social_accounts(company_id, id) ON DELETE CASCADE
);

ALTER TABLE studio_social_connections
  ALTER COLUMN expires_at DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS provider_business_id TEXT,
  ADD COLUMN IF NOT EXISTS provider_config_id TEXT;

ALTER TABLE studio_post_destinations
  ADD COLUMN IF NOT EXISTS auto_publish BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scheduled_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS publish_state TEXT CHECK (publish_state IN ('processing', 'failed')),
  ADD COLUMN IF NOT EXISTS publish_error TEXT CHECK (char_length(publish_error) <= 500),
  ADD COLUMN IF NOT EXISTS publish_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS publish_next_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS publish_container_id TEXT,
  ADD COLUMN IF NOT EXISTS publish_container_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS publish_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provider_media_id TEXT;

ALTER TABLE studio_post_destinations
  DROP CONSTRAINT IF EXISTS studio_post_destinations_status_check,
  DROP CONSTRAINT IF EXISTS studio_post_destinations_check,
  DROP CONSTRAINT IF EXISTS studio_destination_published,
  DROP CONSTRAINT IF EXISTS studio_destination_live_url,
  DROP CONSTRAINT IF EXISTS studio_destination_schedule_status;
ALTER TABLE studio_post_destinations
  ADD CONSTRAINT studio_post_destinations_status_check
    CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved', 'published_manually', 'published')),
  ADD CONSTRAINT studio_destination_published
    CHECK ((status IN ('published_manually', 'published')) = (published_at IS NOT NULL)),
  ADD CONSTRAINT studio_destination_live_url
    CHECK (CASE status WHEN 'published_manually' THEN live_url IS NOT NULL WHEN 'published' THEN true ELSE live_url IS NULL END),
  ADD CONSTRAINT studio_destination_schedule_status
    CHECK (scheduled_at IS NULL OR status IN ('approved', 'published_manually', 'published'));

CREATE INDEX IF NOT EXISTS idx_studio_destinations_auto_due
  ON studio_post_destinations (scheduled_at) WHERE auto_publish AND status = 'approved';

COMMIT;
