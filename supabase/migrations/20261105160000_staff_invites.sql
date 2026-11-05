-- 3.5 Staff and permissions (D-24, D-25): the list, invite links, activation, and switching an
-- account off and on with a reason. Read with docs/DATABASE.md, "الموظفين".
--
-- * The manager (or whoever has the staff permission) adds a staff row, then
--   create_staff_invite() makes a one-time link that works for 48 hours. Only the hash of its
--   token is stored, so the link can't be rebuilt from the database. A new link replaces the old.
-- * The person opens /activate/<token> and chooses a password. The server (secret key) creates
--   their login and calls use_staff_invite(), which ties it to the staff row, once.
-- * set_staff_active() switches an account off or on, with the reason in the audit log.
--   Switched off, current_staff_id() is null at once, so every database call stops (D-25);
--   their work stays under their name.

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  -- A newer link for the same person, or switching the account off, ends this one.
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id)
);

create unique index staff_invites_token_key on public.staff_invites (token_hash);
create index staff_invites_staff_idx on public.staff_invites (staff_id);

select public.setup_data_table('public.staff_invites', array['token_hash']);

alter table public.staff_invites enable row level security;
-- Nobody reads invites directly; the functions below do.
revoke all on public.staff_invites from anon, authenticated;
grant select, insert, update on public.staff_invites to service_role;

create function public.invite_token_hash(p_token text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$ select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') $$;

-- May the person asking manage this staff member? The same rules as staff RLS (1.1): the staff
-- permission, only a manager touches a manager, and only a manager touches their own row.
create function public.may_manage_staff(p_staff uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_permission('staff') and exists (
    select 1 from public.staff s
    where s.id = p_staff and s.archived_at is null
      and (s.role <> 'owner' or public.staff_role() = 'owner')
      and (s.id <> public.current_staff_id() or public.staff_role() = 'owner')
  )
$$;

-- A new activation link for someone who hasn't activated yet. Returns the token (shown once,
-- in the link); any earlier link for them stops working.
create function public.create_staff_invite(p_staff uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s public.staff;
  token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.may_manage_staff(p_staff) then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'may not invite this staff member';
  end if;
  select * into s from public.staff where id = p_staff for update;
  if s.user_id is not null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'this account is already activated';
  end if;
  if not s.is_active then
    raise exception 'account_disabled' using errcode = 'P0001', detail = 'switch the account on first';
  end if;
  update public.staff_invites set revoked_at = now()
    where staff_id = p_staff and used_at is null and revoked_at is null;
  insert into public.staff_invites (staff_id, token_hash, expires_at)
    values (p_staff, public.invite_token_hash(token), now() + interval '48 hours');
  return token;
end;
$$;

-- Whose link is this, if it still works? For the activation page (the server, secret key).
create function public.invite_lookup(p_token text)
returns table (staff_id uuid, name text, username text, expires_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.name, s.username, i.expires_at
  from public.staff_invites i
  join public.staff s on s.id = i.staff_id
  where i.token_hash = public.invite_token_hash(p_token)
    and i.used_at is null and i.revoked_at is null and i.expires_at > now()
    and s.user_id is null and s.is_active and s.archived_at is null
$$;

-- Ties the new login to the staff row and uses the link up. Once only; false if the link no
-- longer works (used, replaced, expired, or the account was switched off meanwhile).
create function public.use_staff_invite(p_token text, p_user uuid)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  inv public.staff_invites;
begin
  select i.* into inv from public.staff_invites i
  where i.token_hash = public.invite_token_hash(p_token)
  for update;
  if not found or inv.used_at is not null or inv.revoked_at is not null or inv.expires_at <= now() then
    return false;
  end if;
  update public.staff set user_id = p_user, activated_at = now()
    where id = inv.staff_id and user_id is null and is_active and archived_at is null;
  if not found then
    return false;
  end if;
  update public.staff_invites set used_at = now() where id = inv.id;
  return true;
end;
$$;

-- Switch an account off (with the reason, D-25) or back on. Off also ends any link not used yet.
create function public.set_staff_active(p_staff uuid, p_active boolean, p_reason text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if p_staff = public.current_staff_id() and not p_active then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'you can''t switch yourself off';
  end if;
  if not public.may_manage_staff(p_staff) then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'may not change this staff member';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the reason is required';
  end if;
  perform set_config('app.reason', btrim(p_reason), true);
  update public.staff set is_active = p_active where id = p_staff and is_active <> p_active;
  if not p_active then
    update public.staff_invites set revoked_at = now()
      where staff_id = p_staff and used_at is null and revoked_at is null;
  end if;
  perform set_config('app.reason', '', true);
  return true;
end;
$$;

-- The staff screen: everyone (with the staff permission), managers first, with the last
-- successful sign-in and whether an activation link is waiting.
create function public.staff_list()
returns table (
  id uuid,
  username text,
  name text,
  phone text,
  email text,
  role text,
  extra_permissions text[],
  revoked_permissions text[],
  access text,
  mfa_required boolean,
  is_active boolean,
  activated boolean,
  invite_expires_at timestamptz,
  last_login_at timestamptz,
  permissions text[]
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_permission('staff') then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the staff permission';
  end if;
  return query
  select s.id, s.username, s.name, s.phone, s.email, s.role, s.extra_permissions, s.revoked_permissions,
    s.access, s.mfa_required, s.is_active, s.user_id is not null,
    (select max(i.expires_at) from public.staff_invites i
       where i.staff_id = s.id and i.used_at is null and i.revoked_at is null and i.expires_at > now()),
    (select max(e.at) from public.login_events e where e.staff_id = s.id and e.success),
    public.effective_permissions(s.role, s.extra_permissions, s.revoked_permissions)
  from public.staff s
  where s.archived_at is null
  order by array_position(array['owner', 'office', 'followup'], s.role), not s.is_active, s.name;
end;
$$;

revoke execute on function
  public.invite_token_hash(text),
  public.may_manage_staff(uuid),
  public.create_staff_invite(uuid),
  public.invite_lookup(text),
  public.use_staff_invite(text, uuid),
  public.set_staff_active(uuid, boolean, text),
  public.staff_list()
from public, anon, authenticated, service_role;

grant execute on function public.create_staff_invite(uuid), public.set_staff_active(uuid, boolean, text), public.staff_list()
  to authenticated;
grant execute on function public.invite_lookup(text), public.use_staff_invite(text, uuid) to service_role;
