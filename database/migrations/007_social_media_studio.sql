ALTER TABLE users ADD COLUMN IF NOT EXISTS studio_roles TEXT[] NOT NULL DEFAULT '{}'
  CHECK (studio_roles <@ ARRAY['editor', 'approver']::TEXT[]
    AND array_position(studio_roles, NULL) IS NULL);
