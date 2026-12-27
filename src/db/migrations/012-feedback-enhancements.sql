ALTER TABLE feedback ADD COLUMN tracking_code TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback ADD COLUMN page_url TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback ADD COLUMN public_reply TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_feedback_tracking_code ON feedback(tracking_code);
