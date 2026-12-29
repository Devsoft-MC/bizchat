-- DevChat local development schema (legacy database identifier retained)
-- Target database: bizchat_local

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  country TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Riyadh',
  address TEXT,
  contact_mobile TEXT,
  logo_url TEXT,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT,
  employee_code TEXT,
  job_title TEXT,
  mobile_number TEXT,
  username TEXT,
  country_code TEXT CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  timezone TEXT,
  email TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('super_admin', 'company_admin', 'user')),
  studio_roles TEXT[] NOT NULL DEFAULT '{}'
    CHECK (studio_roles <@ ARRAY['editor', 'approver']::TEXT[]
      AND array_position(studio_roles, NULL) IS NULL),
  profile_photo_url TEXT,
  account_link_id UUID,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  last_login_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  is_online BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES users(id),
  deactivated_at TIMESTAMPTZ,
  deactivated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_login_identity_required CHECK (mobile_number IS NOT NULL OR username IS NOT NULL),
  UNIQUE (company_id, mobile_number),
  UNIQUE (company_id, username),
  UNIQUE (company_id, employee_code)
);

ALTER TABLE companies
  ADD CONSTRAINT companies_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES users(id);

CREATE TABLE departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  parent_department_id UUID REFERENCES departments(id),
  name TEXT NOT NULL,
  description TEXT,
  manager_user_id UUID REFERENCES users(id),
  created_by UUID REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE user_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, department_id)
);

CREATE TABLE groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id),
  name TEXT NOT NULL,
  description TEXT,
  group_type TEXT NOT NULL DEFAULT 'official' CHECK (group_type IN ('official', 'special', 'custom')),
  scope_type TEXT NOT NULL DEFAULT 'department' CHECK (scope_type IN ('department', 'company', 'custom')),
  privacy_type TEXT NOT NULL DEFAULT 'private' CHECK (privacy_type IN ('public', 'private', 'restricted')),
  approval_required BOOLEAN NOT NULL DEFAULT false,
  is_system_group BOOLEAN NOT NULL DEFAULT false,
  created_by UUID NOT NULL REFERENCES users(id),
  last_message_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);

CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  group_id UUID REFERENCES groups(id),
  conversation_type TEXT NOT NULL CHECK (conversation_type IN ('direct', 'group')),
  title TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  last_message_id UUID,
  last_message_at TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE conversation_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, user_id)
);

CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id),
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'file', 'audio')),
  reply_to_message_id UUID REFERENCES messages(id),
  content TEXT,
  edited_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE conversations
  ADD CONSTRAINT conversations_last_message_id_fkey
  FOREIGN KEY (last_message_id) REFERENCES messages(id);

CREATE TABLE message_statuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('sent', 'delivered', 'read')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE TABLE attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_type TEXT,
  mime_type TEXT,
  file_size BIGINT,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  checksum TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id),
  group_id UUID REFERENCES groups(id),
  created_by UUID NOT NULL REFERENCES users(id),
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'ringing', 'ongoing', 'ended', 'cancelled', 'declined', 'missed', 'failed')),
  room_name TEXT NOT NULL UNIQUE,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  ended_by UUID REFERENCES users(id),
  end_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE call_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  is_muted BOOLEAN NOT NULL DEFAULT false,
  is_camera_on BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'accepted', 'joined', 'left', 'declined', 'missed', 'busy')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (call_id, user_id)
);

CREATE TABLE call_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('created', 'ringing', 'accepted', 'declined', 'missed', 'busy', 'failed', 'joined', 'left', 'muted', 'unmuted', 'camera_on', 'camera_off', 'ended')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  organizer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  notes TEXT NOT NULL DEFAULT '',
  join_url TEXT CHECK (char_length(join_url) <= 2048),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE meeting_participants (
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (meeting_id, user_id)
);

CREATE TABLE user_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_type TEXT NOT NULL CHECK (device_type IN ('web', 'ios', 'android')),
  device_name TEXT,
  push_token TEXT,
  last_active_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE device_key_bundles (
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

CREATE INDEX idx_device_key_bundles_company_user
  ON device_key_bundles(company_id, user_id);

CREATE TABLE device_one_time_prekeys (
  device_id UUID NOT NULL REFERENCES user_devices(id) ON DELETE CASCADE,
  key_id INTEGER NOT NULL CHECK (key_id >= 0),
  public_key TEXT NOT NULL,
  claimed_at TIMESTAMPTZ,
  claimed_by_device_id UUID REFERENCES user_devices(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, key_id)
);

CREATE INDEX idx_device_one_time_prekeys_available
  ON device_one_time_prekeys(device_id, key_id)
  WHERE claimed_at IS NULL;

CREATE TABLE message_envelopes (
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

CREATE INDEX idx_message_envelopes_pending_recipient
  ON message_envelopes(recipient_device_id, created_at)
  WHERE delivered_at IS NULL;

CREATE INDEX idx_message_envelopes_expiry
  ON message_envelopes(expires_at);

CREATE TABLE approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES users(id),
  request_type TEXT NOT NULL,
  entity_type TEXT,
  entity_id UUID,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  rejected_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id),
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  due_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE task_assignees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'accepted', 'completed', 'removed')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (task_id, user_id)
);

CREATE TABLE announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  published_by UUID NOT NULL REFERENCES users(id),
  published_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id),
  device_name TEXT NOT NULL,
  device_type TEXT NOT NULL CHECK (device_type IN ('light', 'switch', 'camera', 'other')),
  location_name TEXT,
  network_address TEXT,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'maintenance', 'disabled')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE device_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  role TEXT,
  permission_type TEXT NOT NULL CHECK (permission_type IN ('view', 'control', 'admin')),
  granted_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR role IS NOT NULL)
);

CREATE TABLE device_action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  previous_state TEXT,
  new_state TEXT,
  ip_address INET,
  user_agent TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE camera_streams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  stream_name TEXT NOT NULL,
  stream_url TEXT NOT NULL,
  access_type TEXT NOT NULL DEFAULT 'internal' CHECK (access_type IN ('internal', 'external', 'vpn')),
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'disabled')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  ip_address INET,
  user_agent TEXT,
  before_data JSONB,
  after_data JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_company_status ON users(company_id, status);
CREATE INDEX idx_users_company_employee_code ON users(company_id, employee_code);
CREATE INDEX idx_users_company_mobile_number ON users(company_id, mobile_number);
CREATE INDEX idx_users_account_link_id ON users(account_link_id) WHERE account_link_id IS NOT NULL;
CREATE INDEX idx_departments_company_manager ON departments(company_id, manager_user_id);
CREATE INDEX idx_groups_company_department_status ON groups(company_id, department_id, status);
CREATE INDEX idx_group_members_group_user ON group_members(group_id, user_id);
CREATE INDEX idx_conversations_company_group_last_message ON conversations(company_id, group_id, last_message_at);
CREATE INDEX idx_conversation_members_conversation_user ON conversation_members(conversation_id, user_id);
CREATE INDEX idx_messages_conversation_created_at ON messages(conversation_id, created_at);
CREATE INDEX idx_messages_conversation_reply ON messages(conversation_id, reply_to_message_id);
CREATE INDEX idx_message_statuses_message_user ON message_statuses(message_id, user_id);
CREATE INDEX idx_user_devices_user_status ON user_devices(user_id, status);
CREATE INDEX idx_approval_requests_company_status_type ON approval_requests(company_id, status, request_type);
CREATE INDEX idx_tasks_company_department_status_due ON tasks(company_id, department_id, status, due_at);
CREATE INDEX idx_task_assignees_task_user ON task_assignees(task_id, user_id);
CREATE INDEX idx_announcements_company_department_status ON announcements(company_id, department_id, status);
CREATE INDEX idx_calls_company_status_started ON calls(company_id, status, started_at);
CREATE INDEX idx_call_participants_call_user ON call_participants(call_id, user_id);
CREATE INDEX idx_call_events_call_created ON call_events(call_id, created_at);
CREATE INDEX idx_meetings_company_starts ON meetings(company_id, starts_at);
CREATE INDEX idx_meeting_participants_user_meeting ON meeting_participants(user_id, meeting_id);
CREATE INDEX idx_devices_company_department_type_status ON devices(company_id, department_id, device_type, status);
CREATE INDEX idx_device_permissions_device_user ON device_permissions(device_id, user_id);
CREATE INDEX idx_device_action_logs_company_device_created ON device_action_logs(company_id, device_id, created_at);
CREATE INDEX idx_camera_streams_company_device_status ON camera_streams(company_id, device_id, status);
CREATE INDEX idx_audit_logs_company_entity ON audit_logs(company_id, entity_type, entity_id);
CREATE INDEX idx_audit_logs_actor_created ON audit_logs(actor_id, created_at);

CREATE TABLE studio_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  caption TEXT NOT NULL CHECK (char_length(caption) <= 2200),
  media_name TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'video/mp4')),
  media BYTEA NOT NULL CHECK (octet_length(media) BETWEEN 1 AND 26214400),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved')),
  review_note TEXT CHECK (char_length(review_note) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  caption_align TEXT NOT NULL DEFAULT 'left' CHECK (caption_align IN ('left', 'center', 'right', 'justify'))
);

CREATE INDEX idx_studio_posts_company_updated ON studio_posts (company_id, updated_at DESC, id DESC);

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

ALTER TABLE studio_posts ADD COLUMN IF NOT EXISTS destination_mode BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_posts_company_id_id ON studio_posts (company_id, id);

CREATE TABLE IF NOT EXISTS studio_post_destinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  post_id UUID NOT NULL,
  account_id UUID NOT NULL,
  caption TEXT NOT NULL CHECK (char_length(caption) <= 2200),
  promotion_mode TEXT NOT NULL DEFAULT 'organic' CHECK (promotion_mode IN ('organic', 'paid')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved', 'published_manually')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  review_note TEXT CHECK (char_length(review_note) <= 1000),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  scheduled_at TIMESTAMPTZ,
  live_url TEXT CHECK (char_length(live_url) <= 2048),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, post_id, account_id),
  FOREIGN KEY (company_id, post_id) REFERENCES studio_posts(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, account_id) REFERENCES studio_social_accounts(company_id, id) ON DELETE CASCADE,
  CHECK ((status = 'published_manually') = (live_url IS NOT NULL AND published_at IS NOT NULL)),
  CONSTRAINT studio_destination_schedule_status
    CHECK (scheduled_at IS NULL OR status IN ('approved', 'published_manually'))
);

CREATE INDEX IF NOT EXISTS idx_studio_post_destinations_updated
  ON studio_post_destinations (company_id, updated_at DESC, id DESC);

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
  ad_account_id TEXT,
  location_key TEXT,
  location_type TEXT,
  location_name TEXT,
  location_country_code CHAR(2),
  location_country_name TEXT,
  location_region TEXT,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, destination_id),
  FOREIGN KEY (company_id, destination_id)
    REFERENCES studio_post_destinations(company_id, id) ON DELETE CASCADE,
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_studio_paid_promotion_briefs_company_updated
  ON studio_paid_promotion_briefs (company_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS studio_paid_promotion_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  destination_id UUID NOT NULL,
  approved_by UUID NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_version INTEGER NOT NULL CHECK (approved_version > 0),
  approved_snapshot JSONB NOT NULL CHECK (jsonb_typeof(approved_snapshot) = 'object'),
  acknowledgement TEXT NOT NULL CHECK (char_length(acknowledgement) BETWEEN 20 AND 1000),
  revoked_at TIMESTAMPTZ,
  revoked_by UUID,
  revoke_reason TEXT CHECK (revoke_reason IS NULL OR char_length(revoke_reason) <= 500),
  FOREIGN KEY (company_id, destination_id)
    REFERENCES studio_post_destinations(company_id, id) ON DELETE CASCADE,
  UNIQUE (company_id, destination_id, approved_version)
);

CREATE INDEX IF NOT EXISTS idx_studio_paid_promotion_approvals_current
  ON studio_paid_promotion_approvals(company_id, destination_id, approved_version DESC)
  WHERE revoked_at IS NULL;

CREATE OR REPLACE FUNCTION protect_studio_paid_promotion_approval_snapshot()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.company_id, NEW.destination_id, NEW.approved_by, NEW.approved_at,
         NEW.approved_version, NEW.approved_snapshot, NEW.acknowledgement)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.company_id, OLD.destination_id, OLD.approved_by, OLD.approved_at,
         OLD.approved_version, OLD.approved_snapshot, OLD.acknowledgement) THEN
    RAISE EXCEPTION 'Paid promotion approval snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_studio_paid_promotion_approval_snapshot ON studio_paid_promotion_approvals;
CREATE TRIGGER trg_protect_studio_paid_promotion_approval_snapshot
  BEFORE UPDATE ON studio_paid_promotion_approvals
  FOR EACH ROW EXECUTE FUNCTION protect_studio_paid_promotion_approval_snapshot();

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

ALTER TABLE studio_paid_promotion_briefs
  DROP CONSTRAINT IF EXISTS studio_paid_promotion_briefs_location_fields_check;
ALTER TABLE studio_paid_promotion_briefs
  ADD CONSTRAINT studio_paid_promotion_briefs_location_fields_check CHECK (
    (ad_account_id IS NULL AND location_key IS NULL AND location_type IS NULL AND location_name IS NULL
      AND location_country_code IS NULL AND location_country_name IS NULL AND location_region IS NULL)
    OR
    (ad_account_id IS NOT NULL AND location_key IS NOT NULL AND location_type IS NOT NULL
      AND location_type IN ('city', 'region') AND location_name IS NOT NULL
      AND location_country_code IS NOT NULL AND location_country_code ~ '^[A-Z]{2}$'
      AND location_country_name IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS studio_reel_preparations (
  company_id UUID NOT NULL,
  post_id UUID NOT NULL,
  claim_id UUID NOT NULL,
  lease_until TIMESTAMPTZ NOT NULL,
  media BYTEA CHECK (octet_length(media) BETWEEN 1 AND 100000000),
  error TEXT CHECK (char_length(error) <= 500),
  PRIMARY KEY (company_id, post_id),
  FOREIGN KEY (company_id, post_id) REFERENCES studio_posts(company_id, id) ON DELETE CASCADE,
  CHECK (media IS NULL OR error IS NULL)
);

-- Preserve Meta IDs for reconciliation even if Studio's source post is removed.
CREATE TABLE IF NOT EXISTS studio_paid_promotion_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  destination_id UUID NOT NULL,
  approval_id UUID NOT NULL,
  requested_by UUID NOT NULL,
  ad_account_id TEXT NOT NULL CHECK (ad_account_id ~ '^[0-9]{1,40}$'),
  story_id TEXT CHECK (story_id ~ '^[0-9]{1,40}_[0-9]{1,40}$'),
  platform TEXT NOT NULL DEFAULT 'facebook',
  page_id TEXT,
  instagram_user_id TEXT,
  video_id TEXT,
  approved_snapshot JSONB NOT NULL CHECK (jsonb_typeof(approved_snapshot) = 'object'),
  state TEXT NOT NULL DEFAULT 'creating' CHECK (state IN ('creating', 'processing_video', 'created_paused', 'needs_review')),
  campaign_id TEXT,
  ad_set_id TEXT,
  creative_id TEXT,
  ad_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, destination_id),
  CONSTRAINT studio_paid_promotion_runs_source_check CHECK (
    (platform = 'facebook' AND story_id IS NOT NULL AND page_id IS NULL AND instagram_user_id IS NULL
      AND video_id IS NULL AND state <> 'processing_video')
    OR (platform = 'instagram' AND story_id IS NULL AND page_id IS NOT NULL AND instagram_user_id IS NOT NULL
      AND page_id ~ '^[0-9]{1,40}$' AND instagram_user_id ~ '^[0-9]{1,40}$'
      AND (video_id IS NULL OR video_id ~ '^[0-9]{1,40}$')
      AND (state NOT IN ('processing_video', 'created_paused') OR video_id IS NOT NULL))
  ),
  CHECK (state <> 'created_paused' OR
    (campaign_id IS NOT NULL AND ad_set_id IS NOT NULL AND creative_id IS NOT NULL AND ad_id IS NOT NULL))
);
-- Old approvals and paused campaigns never enqueue a delivery.
ALTER TABLE studio_post_destinations
  ADD COLUMN IF NOT EXISTS review_plan JSONB,
  ADD COLUMN IF NOT EXISTS ad_delivery JSONB,
  ADD COLUMN IF NOT EXISTS ad_next_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS studio_ads_due ON studio_post_destinations(ad_next_at)
  WHERE ad_next_at IS NOT NULL;
