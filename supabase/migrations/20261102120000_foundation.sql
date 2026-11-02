-- 1.1 Foundation: extensions, office settings, staff and permissions.
-- Decisions: D-12 (Asia/Hebron), D-24 (permissions and roles), D-25 (staff added by the
-- manager), D-26 (two-step code required for the manager), D-40 (monthly message cap).
--
-- Access is always granted explicitly: the project has "Automatically expose new tables"
-- off, and this file also stops Supabase's default grants to anon/authenticated, so any
-- new table or function is closed until its migration grants it.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pg_cron;

-- Nothing new is reachable from the API by default. Every migration grants what it needs.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

-- "Today" in Palestine, never the server's day (D-12).
create function public.today_hebron()
returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Hebron')::date $$;

-- A phone number with its country code, like +970599123456 (D-13).
create function public.is_e164(p text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$ select p ~ '^\+[1-9][0-9]{7,14}$' $$;

-- ---------------------------------------------------------------------------
-- Permissions and roles (D-24)
-- ---------------------------------------------------------------------------

-- Keep in sync with Permission in lib/queries/types.ts.
create function public.all_permissions()
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select array[
    'customers', 'policies', 'licenses', 'finance', 'finance_correct', 'archive', 'followup',
    'reports', 'reports_finance', 'sensitive', 'import', 'export', 'settings', 'staff', 'audit'
  ]
$$;

-- What each ready-made role gives. followup reads customers and policies but doesn't edit
-- them: the tables' write policies also check staff_role() <> 'followup'.
create function public.role_permissions(p_role text)
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_role
    when 'owner' then public.all_permissions()
    when 'office' then array['customers', 'policies', 'licenses', 'finance', 'archive', 'followup', 'reports', 'sensitive']
    when 'followup' then array['followup', 'customers', 'policies']
    else '{}'::text[]
  end
$$;

-- Role, plus extras, minus what was taken away for this person. The owner always has everything.
create function public.effective_permissions(p_role text, p_extra text[], p_revoked text[])
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(array_agg(distinct p order by p), '{}')
  from unnest(public.role_permissions(p_role) || coalesce(p_extra, '{}')) as p
  where p_role = 'owner' or not (p = any (coalesce(p_revoked, '{}')))
$$;

-- ---------------------------------------------------------------------------
-- Staff (D-25)
-- ---------------------------------------------------------------------------

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  -- Set when the person activates the account from the invite link (task 3.5).
  user_id uuid unique references auth.users (id) on delete restrict,
  username text not null check (username ~ '^[a-z0-9._-]{3,32}$'),
  name text not null check (length(btrim(name)) between 2 and 100),
  phone text check (public.is_e164(phone)),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null check (role in ('owner', 'office', 'followup')),
  extra_permissions text[] not null default '{}' check (extra_permissions <@ public.all_permissions()),
  revoked_permissions text[] not null default '{}' check (revoked_permissions <@ public.all_permissions()),
  access text not null default 'anywhere' check (access in ('anywhere', 'office_only')),
  mfa_required boolean not null default false,
  is_active boolean not null default true,
  activated_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  -- The manager always signs in with a two-step code (D-26).
  constraint staff_owner_needs_mfa check (role <> 'owner' or mfa_required)
);

create unique index staff_username_key on public.staff (username);
create index staff_active_idx on public.staff (is_active) where archived_at is null;

-- The staff member making this request, or null: not signed in, deactivated, archived, or
-- required to use the two-step code and hasn't yet in this session (aal2).
-- security definer so the staff table's own RLS can use it without looping.
create function public.current_staff_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select s.id
  from public.staff s
  where s.user_id = auth.uid()
    and s.is_active
    and s.archived_at is null
    and (not s.mfa_required or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2')
$$;

create function public.staff_role()
returns text
language sql stable security definer
set search_path = ''
as $$ select s.role from public.staff s where s.id = public.current_staff_id() $$;

-- What the current staff member may do. Empty for anyone else.
create function public.my_permissions()
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    (select public.effective_permissions(s.role, s.extra_permissions, s.revoked_permissions)
     from public.staff s where s.id = public.current_staff_id()),
    '{}'
  )
$$;

-- For RLS and server actions: may the current staff member do p? A typo in p is an error,
-- not a silent "no".
create function public.has_permission(p text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if p is null or not (p = any (public.all_permissions())) then
    raise exception 'unknown permission: %', p using errcode = 'invalid_parameter_value';
  end if;
  return p = any (public.my_permissions());
end;
$$;

-- There's always at least one active manager, so nobody can lock the office out.
create function public.keep_one_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'owner' and old.is_active and old.archived_at is null
     and (new.role <> 'owner' or not new.is_active or new.archived_at is not null)
     and not exists (
       select 1 from public.staff s
       where s.id <> old.id and s.role = 'owner' and s.is_active and s.archived_at is null
     ) then
    raise exception 'the last active manager can''t be removed or deactivated'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger keep_one_owner
before update on public.staff
for each row execute function public.keep_one_owner();

-- ---------------------------------------------------------------------------
-- Office settings: a single row (D-21, D-22, D-26, D-40)
-- ---------------------------------------------------------------------------

create table public.office_settings (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton),
  name text not null default 'مكتب الوفاء للتأمين' check (length(btrim(name)) > 0),
  phones text[] not null default '{}',
  whatsapp text check (public.is_e164(whatsapp)),
  address text,
  default_currency char(3) not null default 'ILS' check (default_currency in ('ILS', 'JOD', 'USD')),
  reminder_send_time time not null default '09:00',
  escalate_after_unanswered integer not null default 2 check (escalate_after_unanswered between 1 and 10),
  sms_enabled boolean not null default false,
  whatsapp_api_enabled boolean not null default false,
  monthly_message_cap integer not null default 3000 check (monthly_message_cap >= 0),
  session_hours integer not null default 12 check (session_hours between 1 and 72),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id)
);

create function public.all_e164(p text[])
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$ select coalesce(bool_and(public.is_e164(x)), true) from unnest(p) as x $$;

alter table public.office_settings add constraint office_settings_phones_e164 check (public.all_e164(phones));

insert into public.office_settings default values;

-- ---------------------------------------------------------------------------
-- Row level security (D-24)
-- ---------------------------------------------------------------------------

alter table public.staff enable row level security;
alter table public.office_settings enable row level security;

-- Staff: everyone sees their own row; the staff permission sees and edits everyone.
-- Only a manager can make or edit a manager, and nobody but a manager edits their own row
-- (so nobody gives themselves extra permissions).
create policy staff_select on public.staff for select to authenticated
  using (id = public.current_staff_id() or public.has_permission('staff'));

create policy staff_insert on public.staff for insert to authenticated
  with check (public.has_permission('staff') and (role <> 'owner' or public.staff_role() = 'owner'));

create policy staff_update on public.staff for update to authenticated
  using (
    public.has_permission('staff')
    and (role <> 'owner' or public.staff_role() = 'owner')
    and (id <> public.current_staff_id() or public.staff_role() = 'owner')
  )
  with check (public.has_permission('staff') and (role <> 'owner' or public.staff_role() = 'owner'));

-- Settings: any active staff member reads them; the settings permission changes them.
create policy office_settings_select on public.office_settings for select to authenticated
  using (public.current_staff_id() is not null);

create policy office_settings_update on public.office_settings for update to authenticated
  using (public.has_permission('settings'))
  with check (public.has_permission('settings'));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.staff, public.office_settings from anon, authenticated;

grant select on public.staff to authenticated;
-- user_id, activated_at and last_login_at are set by the server only (activation, sign-in).
grant insert (username, name, phone, email, role, extra_permissions, revoked_permissions, access, mfa_required, is_active)
  on public.staff to authenticated;
grant update (username, name, phone, email, role, extra_permissions, revoked_permissions, access, mfa_required, is_active,
              archived_at, archive_reason)
  on public.staff to authenticated;

grant select, update on public.office_settings to authenticated;

grant select, insert, update on public.staff, public.office_settings to service_role;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.today_hebron(),
  public.is_e164(text),
  public.all_e164(text[]),
  public.all_permissions(),
  public.role_permissions(text),
  public.effective_permissions(text, text[], text[]),
  public.current_staff_id(),
  public.staff_role(),
  public.my_permissions(),
  public.has_permission(text)
to authenticated, service_role;
