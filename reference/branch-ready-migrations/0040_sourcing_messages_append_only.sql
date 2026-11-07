-- 0040: what was said on a sourcing request is part of the evidence in a dispute, so messages can be neither edited nor deleted.
-- (Writes already go only through the send-sourcing-message function; this closes the last gap, a buggy or compromised server path.)
create or replace function sourcing_messages_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'sourcing_messages is append-only.' using errcode = 'restrict_violation';
end $$;
drop trigger if exists sourcing_messages_append_only_trg on sourcing_messages;
create trigger sourcing_messages_append_only_trg before update or delete on sourcing_messages for each row execute function sourcing_messages_append_only();
