-- The office asked to drop the lock after 5 wrong tries (18/11/2026, D-26). Every attempt is
-- still written to login_events and the audit log; nothing locks any more. The function stays
-- (same signature) so sign_in_lookup and record_sign_in keep working unchanged.
create or replace function public.login_locked_until(p_login text, p_staff uuid default null)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$ select null::timestamptz $$;
