-- 6.7 «التنبيهات والرسائل»: every reminder of the last days, what became of it and what the
-- customer answered, with the numbers above it. Security invoker: RLS decides (followup).
--
-- Sending is manual for now (B, 9 Nov 2026; 6.9 waits for Meta): a reminder is «جاهزة» until a
-- staff member presses «انبعتت». "Delivered", "read" and "failed" come with the API (6.9).
--
-- Filters: all | ready | sent | no_reply | renew | escalated. p_q: customer name, number or phone.

create function public.message_list(
  p_filter text default 'all',
  p_q text default null,
  p_days integer default 7,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  scheduled_for date,
  sent_at timestamptz,
  step_key text,
  status text,
  customer_id uuid,
  customer_name text,
  kind_label text,
  detail text,
  expires_on date,
  answer text,
  task_status text,
  task_replied boolean,
  assigned_name text,
  follow_up_id uuid,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with term as (
    select nullif(btrim(p_q), '') as raw,
           replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
           public.normalize_phone(p_q) as phone_q
  ),
  base as (
    select r.*, d.kind_label, d.detail, d.expires_on, c.full_name, c.number as cust_number,
           f.id as f_id, f.status as f_status, f.customer_replied_at, f.renewal_requested_at, f.assigned_to,
           (select max(a.at) from public.message_attempts a
            where a.reminder_id = r.id and a.status in ('sent', 'delivered', 'read')) as sent_at,
           (select l.answered from public.confirmation_links l
            where l.subject_type = r.subject_type and l.subject_id = r.subject_id
              and l.answered is not null and l.answered_at >= r.created_at
            order by l.answered_at desc limit 1) as answer
    from public.reminders r
    join public.expiring_documents d on d.subject_type = r.subject_type and d.subject_id = r.subject_id
    join public.customers c on c.id = r.customer_id
    left join lateral (
      select f2.* from public.follow_up_tasks f2
      where f2.subject_type = r.subject_type and f2.subject_id = r.subject_id
      order by (f2.status <> 'closed') desc, f2.created_at desc limit 1
    ) f on true
    cross join term t
    where r.scheduled_for >= public.today_hebron() - greatest(least(p_days, 90), 1)
      and (
        t.raw is null
        or (t.name_q is not null and c.name_norm like '%' || t.name_q || '%')
        or c.number ilike '%' || t.raw || '%'
        or (t.phone_q is not null and exists (
              select 1 from public.customer_phones ph where ph.customer_id = c.id and ph.phone = t.phone_q))
      )
  ),
  found as (
    select * from base b
    where case p_filter
            when 'ready' then b.status in ('ready', 'scheduled')
            when 'sent' then b.status in ('sent', 'delivered', 'read', 'no_reply')
            when 'no_reply' then b.status in ('sent', 'delivered', 'read', 'no_reply') and b.customer_replied_at is null and b.answer is null
            when 'renew' then b.status = 'renewal_requested' or b.answer = 'renew' or b.renewal_requested_at is not null
            when 'escalated' then b.f_status = 'escalated'
            else true
          end
  ),
  total as (select count(*) as n from found)
  select f.id, f.scheduled_for, f.sent_at, f.step_key, f.status, f.customer_id, f.full_name,
         f.kind_label, f.detail, f.expires_on, f.answer, f.f_status, f.customer_replied_at is not null,
         public.staff_name(f.assigned_to), f.f_id, tt.n
  from found f cross join total tt
  order by f.scheduled_for desc, coalesce(f.sent_at, f.created_at) desc, f.id
  offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
  limit least(greatest(p_page_size, 1), 100)
$$;

-- The numbers: sent, waiting to be sent today or earlier, answered (link or call), renewal asked.
create function public.message_stats(p_days integer default 7)
returns table (sent bigint, ready bigint, answered bigint, renew bigint, escalated bigint)
language sql stable security invoker
set search_path = ''
as $$
  with since as (select public.today_hebron() - greatest(least(p_days, 90), 1) as d),
  r as (select r.* from public.reminders r, since s where r.scheduled_for >= s.d)
  select
    (select count(*) from r where r.status in ('sent', 'delivered', 'read', 'no_reply', 'confirmed', 'renewal_requested', 'contacted')
       and exists (select 1 from public.message_attempts a where a.reminder_id = r.id and a.status in ('sent', 'delivered', 'read'))),
    (select count(*) from r where r.status in ('ready', 'scheduled') and r.scheduled_for <= public.today_hebron()),
    (select count(distinct (f.subject_type, f.subject_id)) from public.follow_up_tasks f, since s
       where f.customer_replied_at >= s.d),
    (select count(*) from public.confirmation_links l, since s where l.answered = 'renew' and l.answered_at >= s.d),
    (select count(*) from public.follow_up_tasks f where f.status = 'escalated')
$$;

revoke execute on function public.message_list(text, text, integer, integer, integer), public.message_stats(integer) from public, anon;
grant execute on function public.message_list(text, text, integer, integer, integer), public.message_stats(integer) to authenticated, service_role;
