BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS username TEXT;

ALTER TABLE users
  ALTER COLUMN mobile_number DROP NOT NULL;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_login_identity_required;

ALTER TABLE users
  ADD CONSTRAINT users_login_identity_required
  CHECK (mobile_number IS NOT NULL OR username IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS users_company_username_unique
  ON users (company_id, username)
  WHERE username IS NOT NULL;

COMMIT;
