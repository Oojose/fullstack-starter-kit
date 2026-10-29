-- 0021: Sourcer becomes a first-class role. Separate file on purpose: a new enum value cannot be
-- used in the same transaction that adds it, so nothing else lives here.
alter type user_role add value if not exists 'sourcer';
