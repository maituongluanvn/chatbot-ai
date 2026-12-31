-- A model can have its own daily message limit for each user. NULL means none of its own.
ALTER TABLE models ADD COLUMN daily_messages INTEGER;
