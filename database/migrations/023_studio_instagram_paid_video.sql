ALTER TABLE studio_paid_promotion_runs
  ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'facebook',
  ADD COLUMN IF NOT EXISTS page_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_user_id TEXT,
  ADD COLUMN IF NOT EXISTS video_id TEXT,
  ALTER COLUMN story_id DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS studio_paid_promotion_runs_state_check,
  DROP CONSTRAINT IF EXISTS studio_paid_promotion_runs_source_check;

ALTER TABLE studio_paid_promotion_runs
  ADD CONSTRAINT studio_paid_promotion_runs_state_check
    CHECK (state IN ('creating', 'processing_video', 'created_paused', 'needs_review')),
  ADD CONSTRAINT studio_paid_promotion_runs_source_check CHECK (
    (platform = 'facebook' AND story_id IS NOT NULL AND page_id IS NULL AND instagram_user_id IS NULL
      AND video_id IS NULL AND state <> 'processing_video')
    OR (platform = 'instagram' AND story_id IS NULL AND page_id IS NOT NULL AND instagram_user_id IS NOT NULL
      AND page_id ~ '^[0-9]{1,40}$' AND instagram_user_id ~ '^[0-9]{1,40}$'
      AND (video_id IS NULL OR video_id ~ '^[0-9]{1,40}$')
      AND (state NOT IN ('processing_video', 'created_paused') OR video_id IS NOT NULL))
  );
