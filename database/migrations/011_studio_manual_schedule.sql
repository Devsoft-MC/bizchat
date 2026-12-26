BEGIN;

ALTER TABLE studio_post_destinations
  ADD COLUMN scheduled_at TIMESTAMPTZ,
  ADD CONSTRAINT studio_destination_schedule_status
    CHECK (scheduled_at IS NULL OR status IN ('approved', 'published_manually'));

COMMIT;
