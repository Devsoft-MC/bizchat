BEGIN;
ALTER TABLE studio_posts ADD COLUMN IF NOT EXISTS caption_align TEXT NOT NULL DEFAULT 'left'
  CHECK (caption_align IN ('left', 'center', 'right', 'justify'));
COMMIT;
