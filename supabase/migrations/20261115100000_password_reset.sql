-- A staff member who forgot their password (D-25): the manager sends a one-time link on
-- WhatsApp, like the activation link (3.5), and the person chooses a new password themself. No
-- email, and the manager never sees the password. Changing your own password (knowing the old
-- one) is in the app, through Supabase Auth; both land in audit_log.
--
-- staff_invites gains kind: 'activate' (the first link) or 'reset' (a new password). A new link
-- of either kind stops the older ones. A reset link works for 24 hours, once.
--
-- create_password_reset(staff): who may manage this staff member (may_manage_staff), for an
--   activated, switched-on account. Returns the token (shown once, in the link).
-- reset_lookup(token): whose link is this, if it still works. The server only (secret key).
-- use_password_reset(token): uses the link up, signs the person out everywhere (their old
--   sessions end, in case the password had leaked), logs it, and returns their login id so the
--   server can set the new password. The server only.

alter table public.staff_invites
  add column kind text not null default 'activate' check (kind in ('activate', 'reset'));

create function public.create_password_reset(p_staff uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s public.staff;
  token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.may_manage_staff(p_staff) then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'may not reset this staff member';
  end if;
  select * into s from public.staff where id = p_staff for update;
  if s.user_id is null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'not activated yet: send an activation link';
  end if;
  if not s.is_active then
    raise exception 'account_disabled' using errcode = 'P0001', detail = 'switch the account on first';
  end if;
  update public.staff_invites set revoked_at = now()
    where staff_id = p_staff and used_at is null and revoked_at is null;
  insert into public.staff_invites (staff_id, token_hash, expires_at, kind)
    values (p_staff, public.invite_token_hash(token), now() + interval '24 hours', 'reset');
  return token;
end;
$$;

create function public.reset_lookup(p_token text)
returns table (staff_id uuid, name text, username text, expires_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.name, s.username, i.expires_at
  from public.staff_invites i
  join public.staff s on s.id = i.staff_id
  where i.token_hash = public.invite_token_hash(p_token) and i.kind = 'reset'
    and i.used_at is null and i.revoked_at is null and i.expires_at > now()
    and s.user_id is not null and s.is_active and s.archived_at is null
$$;

create function public.use_password_reset(p_token text)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  inv public.staff_invites;
  v_user uuid;
begin
  select i.* into inv from public.staff_invites i
  where i.token_hash = public.invite_token_hash(p_token) and i.kind = 'reset'
  for update;
  if not found or inv.used_at is not null or inv.revoked_at is not null or inv.expires_at <= now() then
    return null;
  end if;
  select s.user_id into v_user from public.staff s
  where s.id = inv.staff_id and s.user_id is not null and s.is_active and s.archived_at is null;
  if v_user is null then
    return null;
  end if;
  update public.staff_invites set used_at = now() where id = inv.id;

  -- Their old sessions end (Supabase Auth keeps them in auth.sessions; not in the test stand-in).
  if to_regclass('auth.sessions') is not null then
    begin
      execute 'delete from auth.sessions where user_id = $1' using v_user;
    exception when insufficient_privilege then
      raise warning 'could not end the old sessions of %', v_user;
    end;
  end if;

  perform public.audit_event('update', 'staff', inv.staff_id, 'كلمة سر جديدة من رابط المدير',
                             jsonb_build_object('password', 'reset_link'), inv.staff_id);
  return v_user;
end;
$$;

revoke execute on function public.create_password_reset(uuid), public.reset_lookup(text), public.use_password_reset(text)
  from public, anon, authenticated;
grant execute on function public.create_password_reset(uuid) to authenticated, service_role;
grant execute on function public.reset_lookup(text), public.use_password_reset(text) to service_role;
