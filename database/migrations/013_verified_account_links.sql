BEGIN;

-- Accounts share a link only after their owner has signed in to each of them.
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_link_id UUID;
CREATE INDEX IF NOT EXISTS idx_users_account_link_id ON users(account_link_id) WHERE account_link_id IS NOT NULL;

-- Devices were previously registered for every account with the same mobile number or
-- email. Retire those shared registrations; each device registers again when it opens the app.
UPDATE user_devices
SET status = 'revoked', updated_at = now()
WHERE status = 'active' AND push_token IN (
  SELECT push_token FROM user_devices
  WHERE status = 'active' AND push_token IS NOT NULL
  GROUP BY push_token HAVING count(DISTINCT user_id) > 1
);

COMMIT;
