BEGIN;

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

COMMIT;
