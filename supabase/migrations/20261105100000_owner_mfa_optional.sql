-- D-26 changed: the two-step code is optional for the manager too (it was required).
-- The manager account stays with the manager only, so a strong password is enough for now.
-- The code still works for anyone whose mfa_required is on: turning it back on for the manager
-- is one update, no new code.

alter table public.staff drop constraint staff_owner_needs_mfa;

update public.staff set mfa_required = false where role = 'owner' and mfa_required;
