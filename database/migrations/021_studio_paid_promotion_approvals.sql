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
