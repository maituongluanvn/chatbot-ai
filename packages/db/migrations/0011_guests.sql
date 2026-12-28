-- Only adds, so the code before guests keeps working next to it and ignores it.
-- Guests chat without signing in (#57). Better Auth's anonymous plugin marks their users here.
ALTER TABLE user ADD COLUMN is_anonymous INTEGER DEFAULT false;
-- The daily job looks for guests whose sessions have all ended.
CREATE INDEX idx_user_anonymous ON user (is_anonymous) WHERE is_anonymous = 1;
