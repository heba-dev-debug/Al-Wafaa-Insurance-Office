-- The bell 🔔 (D-48, 22/11/2026): every morning summary is also kept in the site, for each staff
-- member, so it can be found after the phone's notification is gone, and each line opens its own
-- page. The phone notification is now built from the same saved summary (one source, D-36).
--
-- daily_notifications() (the morning job, before sending): today's summary for every active staff
--   member with something to say, one a day; running it again the same day refreshes it.
-- push_digest(): each device gets its owner's summary of today.
-- my_notifications(), notifications_unread(), mark_notifications_read(): the bell and its page.
-- Counts only, never a customer (D-22, D-28).

create table public.staff_notifications (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  for_day date not null,
  kind text not null default 'daily' check (kind in ('daily')),
  title text not null check (length(title) between 1 and 200),
  -- [{text, url}]: each line and the page it opens (a path on this site).
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 10),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id)
);

create unique index staff_notifications_one_a_day on public.staff_notifications (staff_id, kind, for_day);
create index staff_notifications_recent_idx on public.staff_notifications (staff_id, for_day desc);

select public.setup_data_table('public.staff_notifications');

create policy staff_notifications_select on public.staff_notifications for select to authenticated
  using (staff_id = (select public.current_staff_id()));
revoke all on public.staff_notifications from authenticated;
grant select on public.staff_notifications to authenticated;
grant select, insert, update on public.staff_notifications to service_role;

-- Today's lines for one staff member, by their permissions.
create function public.notification_lines(p_permissions text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  d date := public.today_hebron();
  fu boolean := 'followup' = any (p_permissions);
  fin boolean := 'finance' = any (p_permissions);
  docs boolean := fu or 'policies' = any (p_permissions) or 'licenses' = any (p_permissions);
  n bigint;
  lines jsonb := '[]';
begin
  if fu then
    select count(*) into n from public.reminders r where r.status in ('ready', 'scheduled') and r.scheduled_for <= d;
    if n > 0 then
      lines := lines || jsonb_build_object('text', format('%s رسالة واتساب لازم تنبعت', n), 'url', '/messages?filter=ready');
    end if;
    select count(*) into n from public.follow_up_tasks f where f.status <> 'closed' and f.due_on <= d;
    if n > 0 then
      lines := lines || jsonb_build_object('text', format('%s متابعة مستحقة اليوم', n), 'url', '/today');
    end if;
  end if;
  if docs then
    select count(*) into n from public.expiring_documents e where e.status = 'active' and e.expires_on between d and d + 7;
    if n > 0 then
      lines := lines || jsonb_build_object('text', format('%s وثيقة أو رخصة بتنتهي خلال 7 أيام', n), 'url', '/expiring');
    end if;
  end if;
  if fin and exists (
    select 1 from (values ('USD'), ('JOD')) c(code)
    where not exists (select 1 from public.exchange_rates x
                      where x.currency = c.code and x.source = 'office' and x.rate_on = d and x.archived_at is null)
  ) then
    lines := lines || jsonb_build_object('text', 'سعر صرف اليوم لسا ما تأكّد', 'url', '/finance');
  end if;
  return lines;
end;
$$;

-- Today's summary for every active staff member with something to say (the server only).
create function public.daily_notifications()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  d date := public.today_hebron();
  s record;
  l jsonb;
  n integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'the server only';
  end if;
  for s in
    select st.id, public.effective_permissions(st.role, st.extra_permissions, st.revoked_permissions) as p
    from public.staff st where st.is_active and st.archived_at is null
  loop
    l := public.notification_lines(s.p);
    continue when jsonb_array_length(l) = 0;
    insert into public.staff_notifications (staff_id, for_day, title, lines)
    values (s.id, d, 'مكتب الوفاء: شغل اليوم', l)
    on conflict (staff_id, kind, for_day) do update
      set lines = excluded.lines,
          -- Unread again only when something changed.
          read_at = case when public.staff_notifications.lines = excluded.lines then public.staff_notifications.read_at end;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Each device: its owner's summary of today, as one text (null: nothing to say today).
drop function public.push_digest();
create function public.push_digest()
returns table (id uuid, endpoint text, p256dh text, auth text, title text, body text, url text)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.endpoint, s.p256dh, s.auth,
    coalesce(n.title, 'مكتب الوفاء: شغل اليوم'),
    (select string_agg(l ->> 'text', E'\n') from jsonb_array_elements(n.lines) l),
    '/notifications'
  from public.push_subscriptions s
  join public.staff st on st.id = s.staff_id and st.is_active and st.archived_at is null
  left join public.staff_notifications n on n.staff_id = s.staff_id and n.kind = 'daily' and n.for_day = public.today_hebron()
  where s.archived_at is null
$$;

-- The bell's page: my last 30 days.
create function public.my_notifications()
returns table (id uuid, for_day date, title text, lines jsonb, read_at timestamptz, created_at timestamptz)
language sql stable security invoker
set search_path = ''
as $$
  select n.id, n.for_day, n.title, n.lines, n.read_at, n.created_at
  from public.staff_notifications n
  where n.staff_id = public.current_staff_id() and n.for_day >= public.today_hebron() - 30
  order by n.for_day desc
$$;

create function public.notifications_unread()
returns integer
language sql stable security invoker
set search_path = ''
as $$
  select count(*)::integer from public.staff_notifications n
  where n.staff_id = public.current_staff_id() and n.read_at is null and n.for_day >= public.today_hebron() - 30
$$;

create function public.mark_notifications_read()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  k integer;
begin
  update public.staff_notifications set read_at = now()
  where staff_id = public.current_staff_id() and read_at is null;
  get diagnostics k = row_count;
  return k;
end;
$$;

revoke execute on function public.notification_lines(text[]), public.daily_notifications(), public.push_digest() from public, anon, authenticated;
grant execute on function public.daily_notifications(), public.push_digest() to service_role;
revoke execute on function public.my_notifications(), public.notifications_unread(), public.mark_notifications_read() from public, anon;
grant execute on function public.my_notifications(), public.notifications_unread(), public.mark_notifications_read() to authenticated;
