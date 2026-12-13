-- Messages a member may send per day, by plan. NULL means unlimited.
ALTER TABLE plans ADD COLUMN daily_messages INT NULL CHECK (daily_messages IS NULL OR daily_messages > 0);
UPDATE plans SET daily_messages = 20 WHERE id = 'free';
UPDATE plans SET daily_messages = 100 WHERE id = 'premium';
