-- 0041: a Sourcer who has just registered has not applied for verification yet, so their status is 'unverified' (not 'pending').
-- 'pending' means "applied, waiting for operations", and submit_sourcer_verification only accepts unverified or rejected Sourcers; with the old
-- default a newly registered Sourcer could never submit their application.
alter table sourcer_profiles alter column verification_status set default 'unverified';
-- Anyone already stuck in 'pending' without ever having applied (no application note, no submission time) goes back to 'unverified'.
update sourcer_profiles set verification_status = 'unverified' where verification_status = 'pending' and application_note is null and submitted_at is null;
