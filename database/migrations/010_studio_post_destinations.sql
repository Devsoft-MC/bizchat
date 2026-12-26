BEGIN;

ALTER TABLE studio_posts ADD COLUMN IF NOT EXISTS destination_mode BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_posts_company_id_id ON studio_posts (company_id, id);

CREATE TABLE IF NOT EXISTS studio_post_destinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  post_id UUID NOT NULL,
  account_id UUID NOT NULL,
  caption TEXT NOT NULL CHECK (char_length(caption) <= 2200),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved', 'published_manually')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  review_note TEXT CHECK (char_length(review_note) <= 1000),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  live_url TEXT CHECK (char_length(live_url) <= 2048),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, post_id, account_id),
  FOREIGN KEY (company_id, post_id) REFERENCES studio_posts(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, account_id) REFERENCES studio_social_accounts(company_id, id) ON DELETE CASCADE,
  CHECK ((status = 'published_manually') = (live_url IS NOT NULL AND published_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_studio_post_destinations_updated
  ON studio_post_destinations (company_id, updated_at DESC, id DESC);

COMMIT;
