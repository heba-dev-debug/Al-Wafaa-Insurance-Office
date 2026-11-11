-- 9.1 The customer's own link /c/[token] (D-27, R-17): opens the portal from any device, with no
-- account and no password.
--
-- portal_links: one active link per customer. Only the sha256 of the token is kept; the token
-- goes back once, into the WhatsApp message, and is never stored. So sending the link again
-- makes a new one and stops the old one (revoke_reason 'replaced').
--
-- send_portal_link(customer): staff with the customers permission. Needs WhatsApp consent and a
-- WhatsApp number (D-22). Returns the phone, the ready text, and the token.
-- revoke_portal_link(customer): the manager only (D-27). The link stops at once.
-- portal_open(token): the public page, through the secret key only. Every open is counted and
-- lands in audit_log (an update of the link row). A wrong or stopped link gives nothing.
--
-- 9.2 adds what the portal shows (documents, the remaining balance, payments).

create table public.portal_links (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  -- sha256 of the random token, hex.
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  revoked_at timestamptz,
  revoked_by uuid references public.staff (id),
  revoke_reason text check (revoke_reason is null or revoke_reason in ('replaced', 'revoked')),
  open_count integer not null default 0 check (open_count >= 0),
  last_opened_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint portal_links_revoke_has_reason check ((revoked_at is null) = (revoke_reason is null))
);
create unique index portal_links_token_key on public.portal_links (token_hash);
create unique index portal_links_one_active on public.portal_links (customer_id) where revoked_at is null;

select public.setup_data_table('public.portal_links', array['token_hash']);

-- Staff see whether a link is active and how often it was opened, never the hash; only the
-- functions write.
create policy portal_links_select on public.portal_links for select to authenticated
  using ((select public.has_permission('customers')));

revoke all on public.portal_links from anon, authenticated;
grant select (id, customer_id, revoked_at, revoked_by, revoke_reason, open_count, last_opened_at,
              created_at, created_by, updated_at, updated_by)
  on public.portal_links to authenticated;
grant select, insert, update on public.portal_links to service_role;

create function public.send_portal_link(p_customer uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_phone text;
  v_token text;
  v_office text;
begin
  if public.current_staff_id() is null or not public.has_permission('customers') then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية العملاء.');
  end if;

  select x.id, x.full_name, x.whatsapp_consent, x.archived_at into c from public.customers x where x.id = p_customer;
  if c.id is null or c.archived_at is not null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'العميل مش موجود أو مؤرشف.');
  end if;
  if not c.whatsapp_consent then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'العميل ما وافق على رسائل واتساب.');
  end if;
  select ph.phone into v_phone from public.customer_phones ph
  where ph.customer_id = p_customer and ph.archived_at is null and ph.on_whatsapp is not false
  order by ph.is_primary desc, ph.created_at limit 1;
  if v_phone is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_phone', 'message', 'ما في رقم واتساب لهاد العميل. ضيفي رقم من ملفه.');
  end if;

  update public.portal_links
  set revoked_at = now(), revoked_by = public.current_staff_id(), revoke_reason = 'replaced'
  where customer_id = p_customer and revoked_at is null;

  -- 32 random bytes, URL-safe; only the sha256 is kept.
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.portal_links (customer_id, token_hash)
  values (p_customer, encode(extensions.digest(v_token, 'sha256'), 'hex'));

  select o.name into v_office from public.office_settings o limit 1;
  return jsonb_build_object(
    'ok', true,
    'phone', v_phone,
    'text', 'مرحبا ' || split_part(btrim(c.full_name), ' ', 1)
            || '، هاد رابطك الخاص من ' || coalesce(v_office, 'مكتب الوفاء للتأمين')
            || ' لتشوف وثائقك ومواعيد انتهائها ودفعاتك:',
    'token', v_token
  );
end;
$$;

create function public.revoke_portal_link(p_customer uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if public.current_staff_id() is null or public.staff_role() is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'إلغاء الرابط للمدير بس.');
  end if;
  update public.portal_links
  set revoked_at = now(), revoked_by = public.current_staff_id(), revoke_reason = 'revoked'
  where customer_id = p_customer and revoked_at is null;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'ما في رابط شغّال لهاد العميل.');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create function public.portal_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  o record;
  v_name text;
begin
  select o2.name, coalesce(o2.whatsapp, o2.phones[1]) as whatsapp into o from public.office_settings o2 limit 1;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,60}$' then
    return jsonb_build_object('state', 'not_found', 'office', o.name, 'office_whatsapp', o.whatsapp);
  end if;
  select pl.* into l from public.portal_links pl
  join public.customers c on c.id = pl.customer_id
  where pl.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and pl.revoked_at is null and c.archived_at is null
  for update of pl;
  if l.id is null then
    return jsonb_build_object('state', 'not_found', 'office', o.name, 'office_whatsapp', o.whatsapp);
  end if;

  update public.portal_links set open_count = open_count + 1, last_opened_at = now() where id = l.id;
  select split_part(btrim(c.full_name), ' ', 1) into v_name from public.customers c where c.id = l.customer_id;
  return jsonb_build_object(
    'state', 'ok',
    'customer_id', l.customer_id,
    'first_name', v_name,
    'office', o.name,
    'office_whatsapp', o.whatsapp
  );
end;
$$;

revoke execute on function public.send_portal_link(uuid), public.revoke_portal_link(uuid), public.portal_open(text)
  from public, anon, authenticated;
grant execute on function public.send_portal_link(uuid), public.revoke_portal_link(uuid) to authenticated, service_role;
grant execute on function public.portal_open(text) to service_role;
