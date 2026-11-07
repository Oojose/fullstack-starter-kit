-- 0027: Sourcer verification can now end in 'rejected' or 'suspended'. Separate file on purpose (like 0021): a new enum value
-- cannot be used in the same transaction that adds it, and 0028 uses these values.
alter type verification_status add value if not exists 'rejected';
alter type verification_status add value if not exists 'suspended';
