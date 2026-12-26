BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_company_id_id ON users (company_id, id);

CREATE TABLE IF NOT EXISTS studio_social_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('instagram', 'youtube', 'facebook', 'linkedin', 'tiktok', 'x')),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 100),
  handle TEXT NOT NULL CHECK (char_length(handle) BETWEEN 1 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_social_accounts_handle
  ON studio_social_accounts (company_id, platform, lower(handle));

CREATE TABLE IF NOT EXISTS studio_social_account_roles (
  company_id UUID NOT NULL,
  account_id UUID NOT NULL,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('editor', 'approver', 'publisher')),
  PRIMARY KEY (company_id, account_id, user_id, role),
  FOREIGN KEY (company_id, account_id) REFERENCES studio_social_accounts(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, user_id) REFERENCES users(company_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_studio_social_account_roles_user
  ON studio_social_account_roles (company_id, user_id, account_id);

COMMIT;
