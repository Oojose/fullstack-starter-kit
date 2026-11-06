-- New notification channels. Kept in its own migration: a new enum value cannot be used in the transaction that adds it, so the next migration (which uses them) runs after this commits.
alter type channel_type add value if not exists 'push';
alter type channel_type add value if not exists 'sms';
-- 'email' already exists in the enum (migration 0001).
