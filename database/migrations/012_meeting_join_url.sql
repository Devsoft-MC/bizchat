BEGIN;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS join_url TEXT CHECK (char_length(join_url) <= 2048);
COMMIT;
