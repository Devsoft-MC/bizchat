CREATE TABLE IF NOT EXISTS studio_meta_ads_connections (
  company_id UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  meta_user_id TEXT NOT NULL CHECK (meta_user_id ~ '^[0-9]{1,40}$'),
  token_encrypted TEXT NOT NULL,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired')),
  connected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  config_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS studio_meta_ad_accounts (
  company_id UUID NOT NULL REFERENCES studio_meta_ads_connections(company_id) ON DELETE CASCADE,
  ad_account_id TEXT NOT NULL CHECK (ad_account_id ~ '^[0-9]{1,40}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  account_status INTEGER,
  currency CHAR(3) CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  timezone_name TEXT CHECK (char_length(timezone_name) <= 100),
  business_id TEXT CHECK (business_id IS NULL OR business_id ~ '^[0-9]{1,40}$'),
  business_name TEXT CHECK (business_name IS NULL OR char_length(business_name) <= 120),
  selected BOOLEAN NOT NULL DEFAULT false,
  last_seen_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, ad_account_id)
);

CREATE INDEX IF NOT EXISTS idx_studio_meta_ad_accounts_selected
  ON studio_meta_ad_accounts (company_id, selected) WHERE selected;