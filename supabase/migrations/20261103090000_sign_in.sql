-- 3.1 Sign-in: every attempt recorded, 5 wrong tries lock the login for 15 minutes (D-26),
-- and what the server needs to sign a staff member in by username or email.
--
-- Staff logins in Supabase Auth use an internal address (staff_auth_email), never a real
-- inbox: people sign in with their username or their own email, and the server looks up
-- the internal one. Nothing is ever emailed to it.

-- When someone last signed in comes from login_events, so signing in doesn't write a staff
-- update (and an audit line) every time.
alter table public.staff drop column last_login_at;

-- Signing in by email must find one person only.
create unique index staff_email_key on public.staff (lower(email)) where email is not null;

create function public.staff_auth_email(p_staff uuid)
returns text
language sql immutable parallel safe
set search_path = ''
as $$ select p_staff::text || '@staff.alwafaa.invalid' $$;

create table public.login_events (
  id bigint generated always as identity primary key,
  login text not null,
  staff_id uuid references public.staff (id),
  success boolean not null,
  reason text not null check (reason in (
    'ok', 'wrong_password', 'unknown_login', 'locked', 'disabled', 'mfa_ok', 'mfa_wrong'
  )),
  ip text,
  user_agent text,
  at timestamptz not null default now()
);

create index login_events_login_idx on public.login_events (login, at desc);
create index login_events_staff_idx on public.login_events (staff_id, at desc);

create trigger login_events_append_only
before update or delete on public.login_events
for each row execute function public.forbid_change();

create trigger login_events_no_truncate
before truncate on public.login_events
for each statement execute function public.forbid_change();

-- What was typed, in the form it's stored and counted under.
create function public.login_key(p_login text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$ select lower(btrim(coalesce(p_login, ''))) $$;

-- Locked until when, or null. 5 wrong tries (password or code) within 15 minutes, with no
-- success after them, lock the account for 15 minutes from the last wrong try. Counted per
-- person when the login belongs to someone (so switching between username and email buys
-- no extra tries), else per typed text. Attempts made while locked don't extend it.
create function public.login_locked_until(p_login text, p_staff uuid default null)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  with recent as (
    select e.at, e.success, e.reason
    from public.login_events e
    where e.at > now() - interval '15 minutes'
      and case
        when p_staff is not null then e.staff_id = p_staff
        else e.staff_id is null and e.login = public.login_key(p_login)
      end
  ),
  failures as (
    select r.at from recent r
    where r.reason in ('wrong_password', 'unknown_login', 'mfa_wrong')
      and r.at > coalesce((select max(s.at) from recent s where s.success), '-infinity')
  )
  select case when count(*) >= 5 then max(at) + interval '15 minutes' end
  from failures
$$;

-- For the server only (secret key): who is this login, may they try, and with which address.
create function public.sign_in_lookup(p_login text)
returns table (
  staff_id uuid,
  auth_email text,
  can_sign_in boolean,
  mfa_required boolean,
  locked_until timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select
    s.id,
    u.email::text,
    s.is_active and s.archived_at is null and s.user_id is not null,
    s.mfa_required,
    public.login_locked_until(p_login, s.id)
  from public.staff s
  left join auth.users u on u.id = s.user_id
  where s.username = public.login_key(p_login)
     or lower(s.email) = public.login_key(p_login)
  limit 1
$$;

-- For the server only: writes the attempt (and the audit line), and says whether the login
-- is now locked. The 5th wrong try also leaves a 'locked' line for the manager's alerts.
create function public.record_sign_in(
  p_login text,
  p_staff uuid,
  p_success boolean,
  p_reason text,
  p_ip text default null,
  p_user_agent text default null
)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare
  was_locked timestamptz := public.login_locked_until(p_login, p_staff);
  now_locked timestamptz;
begin
  insert into public.login_events (login, staff_id, success, reason, ip, user_agent)
  values (public.login_key(p_login), p_staff, p_success, p_reason, left(p_ip, 64), left(p_user_agent, 300));

  now_locked := public.login_locked_until(p_login, p_staff);

  if p_staff is not null then
    perform public.audit_event(
      'login', 'staff', p_staff, p_reason,
      jsonb_build_object('success', p_success, 'ip', p_ip),
      p_staff
    );
    if was_locked is null and now_locked is not null then
      perform public.audit_event(
        'login', 'staff', p_staff, 'locked',
        jsonb_build_object('locked_until', now_locked, 'ip', p_ip),
        p_staff
      );
    end if;
  end if;

  return now_locked;
end;
$$;

-- For the signed-in person only: enough to route them (sign in again, code, set up the
-- code, or in). Works before the two-step code, unlike current_staff_id().
create function public.my_sign_in_state()
returns table (
  staff_id uuid,
  username text,
  name text,
  role text,
  can_sign_in boolean,
  mfa_required boolean
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.username, s.name, s.role, s.is_active and s.archived_at is null, s.mfa_required
  from public.staff s
  where s.user_id = auth.uid()
$$;

alter table public.login_events enable row level security;

create policy login_events_select on public.login_events for select to authenticated
  using (public.has_permission('audit') or public.has_permission('staff'));

revoke all on public.login_events from anon, authenticated, service_role;
grant select on public.login_events to authenticated, service_role;

revoke execute on function
  public.staff_auth_email(uuid),
  public.login_key(text),
  public.login_locked_until(text, uuid),
  public.sign_in_lookup(text),
  public.record_sign_in(text, uuid, boolean, text, text, text),
  public.my_sign_in_state()
from public, anon, authenticated;

grant execute on function
  public.staff_auth_email(uuid),
  public.login_key(text),
  public.login_locked_until(text, uuid),
  public.sign_in_lookup(text),
  public.record_sign_in(text, uuid, boolean, text, text, text)
to service_role;

grant execute on function public.my_sign_in_state() to authenticated;
