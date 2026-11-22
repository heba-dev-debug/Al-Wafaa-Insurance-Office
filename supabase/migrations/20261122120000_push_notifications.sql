-- Notifications on staff phones (D-48, 22/11/2026). The site installs as an app (PWA), each staff
-- member turns notifications on once per device (that device's push address is kept here), and
-- every morning the server sends each device a short summary, decided here (D-36):
--   * followup: the follow-ups due today, the WhatsApp reminders waiting to be sent, and the
--     documents ending within 7 days;
--   * finance: today's exchange rate, when the office hasn't confirmed one yet (D-49).
-- Nothing about a customer goes in a notification: only counts (D-22, D-28).

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  -- Where the browser's push service takes messages for this device.
  endpoint text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  -- The device's keys for encrypting the message (RFC 8291).
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,30}$'),
  device text check (device is null or length(device) <= 200),
  last_sent_at timestamptz,
  last_error text check (last_error is null or length(last_error) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

create unique index push_subscriptions_endpoint_key on public.push_subscriptions (endpoint) where archived_at is null;
create index push_subscriptions_staff_idx on public.push_subscriptions (staff_id) where archived_at is null;

select public.setup_data_table('public.push_subscriptions', array['p256dh', 'auth']);

-- Staff see their own devices; everything else goes through the functions below.
create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (staff_id = (select public.current_staff_id()));
revoke all on public.push_subscriptions from authenticated;
grant select (id, staff_id, device, last_sent_at, last_error, created_at, archived_at) on public.push_subscriptions to authenticated;
grant select, update on public.push_subscriptions to service_role;

-- This device, for the signed-in staff member. The same address again (or from another staff
-- member on a shared phone) moves to them.
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  sid uuid;
begin
  if me is null then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'staff only';
  end if;
  update public.push_subscriptions
     set archived_at = now(), archive_reason = 'الجهاز انسجّل من جديد'
   where endpoint = p_endpoint and archived_at is null and (staff_id <> me or p256dh <> p_p256dh or auth <> p_auth);
  select id into sid from public.push_subscriptions where endpoint = p_endpoint and archived_at is null;
  if sid is null then
    insert into public.push_subscriptions (staff_id, endpoint, p256dh, auth, device)
    values (me, p_endpoint, p_p256dh, p_auth, left(nullif(btrim(p_device), ''), 200))
    returning id into sid;
  end if;
  return sid;
end;
$$;

-- Turn this device off (only one's own).
create function public.push_unsubscribe(p_endpoint text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.push_subscriptions
     set archived_at = now(), archive_reason = 'الموظف وقّف الإشعارات'
   where endpoint = p_endpoint and archived_at is null and staff_id = public.current_staff_id();
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- The morning summary for every active device: who it is for, and the text (null: nothing to say).
create function public.push_digest()
returns table (id uuid, endpoint text, p256dh text, auth text, title text, body text, url text)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  d date := public.today_hebron();
  n_follow bigint;
  n_whatsapp bigint;
  n_expiring bigint;
  rate_missing boolean;
begin
  select count(*) into n_follow
  from public.follow_up_tasks f where f.status <> 'closed' and f.due_on <= d;
  select count(*) into n_whatsapp
  from public.reminders r where r.status in ('ready', 'scheduled') and r.scheduled_for <= d;
  select count(*) into n_expiring
  from public.expiring_documents e where e.status = 'active' and e.expires_on between d and d + 7;
  -- A currency without the office's rate for today.
  rate_missing := exists (
    select 1 from (values ('USD'), ('JOD')) c(code)
    where not exists (select 1 from public.exchange_rates x
                      where x.currency = c.code and x.source = 'office' and x.rate_on = d and x.archived_at is null));

  return query
  select s.id, s.endpoint, s.p256dh, s.auth,
    'مكتب الوفاء: شغل اليوم'::text,
    nullif(concat_ws(E'\n',
      case when fu and n_whatsapp > 0 then format('%s رسالة واتساب لازم تنبعت', n_whatsapp) end,
      case when fu and n_follow > 0 then format('%s متابعة مستحقة اليوم', n_follow) end,
      case when fu and n_expiring > 0 then format('%s وثيقة أو رخصة بتنتهي خلال 7 أيام', n_expiring) end,
      case when fin and rate_missing then 'سعر صرف اليوم لسا ما تأكّد' end
    ), ''),
    case when fu then '/today' else '/finance' end
  from public.push_subscriptions s
  join public.staff st on st.id = s.staff_id and st.is_active and st.archived_at is null
  cross join lateral (
    select 'followup' = any (p) as fu, 'finance' = any (p) as fin
    from (select public.effective_permissions(st.role, st.extra_permissions, st.revoked_permissions) as p) x
  ) perm
  where s.archived_at is null;
end;
$$;

-- What happened to a send: delivered, or the device is gone (404/410: archived) or failed.
create function public.push_result(p_id uuid, p_ok boolean, p_gone boolean default false, p_error text default null)
returns void
language sql volatile security definer
set search_path = ''
as $$
  update public.push_subscriptions
     set last_sent_at = case when p_ok then now() else last_sent_at end,
         last_error = case when p_ok then null else left(p_error, 300) end,
         archived_at = case when p_gone then now() else archived_at end,
         archive_reason = case when p_gone then 'الجهاز ما عاد يستقبل إشعارات' else archive_reason end
   where id = p_id and archived_at is null
$$;

revoke execute on function public.push_subscribe(text, text, text, text), public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text), public.push_unsubscribe(text) to authenticated;
revoke execute on function public.push_digest(), public.push_result(uuid, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.push_digest(), public.push_result(uuid, boolean, boolean, text) to service_role;
