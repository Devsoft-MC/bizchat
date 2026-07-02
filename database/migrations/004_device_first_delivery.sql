BEGIN;

-- Public key material only. Private identity/session keys never leave the device.
CREATE TABLE IF NOT EXISTS device_key_bundles (
  device_id UUID PRIMARY KEY REFERENCES user_devices(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  protocol_version TEXT NOT NULL,
  identity_public_key TEXT NOT NULL,
  signed_prekey_id INTEGER NOT NULL CHECK (signed_prekey_id >= 0),
  signed_prekey TEXT NOT NULL,
  signed_prekey_signature TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_key_bundles_company_user
  ON device_key_bundles(company_id, user_id);

CREATE TABLE IF NOT EXISTS device_one_time_prekeys (
  device_id UUID NOT NULL REFERENCES user_devices(id) ON DELETE CASCADE,
  key_id INTEGER NOT NULL CHECK (key_id >= 0),
  public_key TEXT NOT NULL,
  claimed_at TIMESTAMPTZ,
  claimed_by_device_id UUID REFERENCES user_devices(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, key_id)
);

CREATE INDEX IF NOT EXISTS idx_device_one_time_prekeys_available
  ON device_one_time_prekeys(device_id, key_id)
  WHERE claimed_at IS NULL;

-- The backend routes ciphertext to a recipient device. It cannot decrypt this payload.
CREATE TABLE IF NOT EXISTS message_envelopes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_device_id UUID NOT NULL REFERENCES user_devices(id) ON DELETE CASCADE,
  recipient_device_id UUID NOT NULL REFERENCES user_devices(id) ON DELETE CASCADE,
  client_message_id UUID NOT NULL,
  envelope_type TEXT NOT NULL DEFAULT 'message'
    CHECK (envelope_type IN ('message', 'attachment_key', 'group_key', 'session_control')),
  ciphertext BYTEA NOT NULL CHECK (octet_length(ciphertext) > 0),
  delivered_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sender_device_id <> recipient_device_id),
  CHECK (expires_at > created_at),
  UNIQUE (sender_device_id, recipient_device_id, client_message_id, envelope_type)
);

CREATE INDEX IF NOT EXISTS idx_message_envelopes_pending_recipient
  ON message_envelopes(recipient_device_id, created_at)
  WHERE delivered_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_message_envelopes_expiry
  ON message_envelopes(expires_at);

COMMIT;
