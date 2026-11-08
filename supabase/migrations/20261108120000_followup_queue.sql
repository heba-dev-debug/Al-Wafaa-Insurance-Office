-- 6.2 «شغل اليوم»: who to contact today, highest priority first, with the numbers above it and
-- the badges in the nav. Security invoker throughout: RLS decides (followup permission for the
-- tasks; policies and licenses for the documents).

-- The documents view gets two more columns at the end: what kind of document it is, and the
-- detail the list shows next to it (the plate, the property's area, or the class).
create or replace view public.expiring_documents with (security_invoker = true) as
select 'policy'::text as subject_type, p.id as subject_id, p.customer_id, p.status, p.expires_on,
       p.responsible_staff_id, t.reminder_schedule_id,
       format('بوليصة %s رقم %s', t.name, p.number) as title,
       format('تأمين %s', t.name) as kind_label,
       coalesce(v.plate, x.area, x.address, p.number) as detail
from public.policies p
join public.insurance_types t on t.id = p.type_id
left join public.vehicles v on v.id = p.vehicle_id
left join public.properties x on x.id = p.property_id
where p.archived_at is null
union all
select 'vehicle_license', l.id, l.customer_id, l.status, l.expires_on, l.responsible_staff_id, null::uuid,
       format('رخصة المركبة %s', v.plate),
       'رخصة مركبة', v.plate
from public.vehicle_licenses l
join public.vehicles v on v.id = l.vehicle_id
where l.archived_at is null
union all
select 'personal_license', l.id, l.customer_id, l.status, l.expires_on, l.responsible_staff_id, t.reminder_schedule_id,
       t.name,
       t.name, case when l.category is not null then 'فئة ' || l.category end
from public.personal_licenses l
join public.license_types t on t.id = l.type_id
where l.archived_at is null;

revoke all on public.expiring_documents from anon, authenticated;
grant select on public.expiring_documents to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The queue
-- ---------------------------------------------------------------------------
-- Filters: all | expired | no_reply | expiring | renew (asked by link) | escalated.
-- p_mine: only the tasks assigned to me.

create function public.followup_queue(
  p_filter text default 'all',
  p_mine boolean default false,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  customer_id uuid,
  customer_number text,
  customer_name text,
  phone text,
  whatsapp_consent boolean,
  subject_type text,
  subject_id uuid,
  kind_label text,
  detail text,
  expires_on date,
  days_left integer,
  status text,
  priority integer,
  unanswered integer,
  replied boolean,
  renewal_requested boolean,
  messages_sent integer,
  last_contact_at timestamptz,
  last_outcome text,
  assigned_to uuid,
  assigned_name text,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with today as (select public.today_hebron() as d),
  q as (
    select f.*, d.kind_label, d.detail, d.expires_on, (d.expires_on - t.d) as days_left
    from public.follow_up_tasks f
    join public.expiring_documents d on d.subject_type = f.subject_type and d.subject_id = f.subject_id
    cross join today t
    where f.status <> 'closed'
      and f.due_on <= t.d
      and (not p_mine or f.assigned_to = (select public.current_staff_id()))
      and case p_filter
            when 'expired' then d.expires_on < t.d
            when 'no_reply' then f.unanswered_count > 0 and f.customer_replied_at is null
            when 'expiring' then d.expires_on >= t.d
            when 'renew' then f.renewal_requested_at is not null
            when 'escalated' then f.status = 'escalated'
            else true
          end
  ),
  total as (select count(*) as n from q),
  page as (
    select * from q
    order by q.priority desc, q.expires_on, q.id
    offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
    limit least(greatest(p_page_size, 1), 100)
  )
  select pg.id, pg.customer_id, c.number, c.full_name,
         (select ph.phone from public.customer_phones ph
          where ph.customer_id = c.id and ph.archived_at is null
          order by ph.is_primary desc, ph.created_at limit 1),
         c.whatsapp_consent,
         pg.subject_type, pg.subject_id, pg.kind_label, pg.detail, pg.expires_on, pg.days_left,
         pg.status, pg.priority, pg.unanswered_count,
         pg.customer_replied_at is not null, pg.renewal_requested_at is not null,
         (select count(*)::int from public.reminders r
          where r.subject_type = pg.subject_type and r.subject_id = pg.subject_id
            and r.status in ('sent', 'delivered', 'read', 'no_reply', 'confirmed', 'renewal_requested')),
         lc.at, lc.outcome,
         pg.assigned_to, public.staff_name(pg.assigned_to),
         tt.n
  from page pg
  cross join total tt
  join public.customers c on c.id = pg.customer_id
  left join lateral (
    select l.at, l.outcome from public.contact_logs l where l.follow_up_id = pg.id order by l.at desc limit 1
  ) lc on true
  order by pg.priority desc, pg.expires_on, pg.id
$$;

-- ---------------------------------------------------------------------------
-- The numbers: the cards on «شغل اليوم», the filter chips, and the nav badges
-- ---------------------------------------------------------------------------

create function public.followup_stats()
returns table (
  due_today bigint,
  due_expired bigint,
  no_reply bigint,
  expiring bigint,
  renew bigint,
  escalated bigint,
  mine bigint,
  expiring_7_policies bigint,
  expiring_7_licenses bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with t as (select public.today_hebron() as d),
  q as (
    select f.status, f.assigned_to, f.unanswered_count, f.customer_replied_at, f.renewal_requested_at, d.expires_on
    from public.follow_up_tasks f
    join public.expiring_documents d on d.subject_type = f.subject_type and d.subject_id = f.subject_id
    cross join t
    where f.status <> 'closed' and f.due_on <= t.d
  ),
  soon as (
    select d.subject_type from public.expiring_documents d, t
    where d.status = 'active' and d.expires_on between t.d and t.d + 7
  )
  select
    (select count(*) from q),
    (select count(*) from q, t where q.expires_on < t.d),
    (select count(*) from q where q.unanswered_count > 0 and q.customer_replied_at is null),
    (select count(*) from q, t where q.expires_on >= t.d),
    (select count(*) from q where q.renewal_requested_at is not null),
    (select count(*) from q where q.status = 'escalated'),
    (select count(*) from q where q.assigned_to = (select public.current_staff_id())),
    (select count(*) from soon where subject_type = 'policy'),
    (select count(*) from soon where subject_type <> 'policy')
$$;

revoke execute on function public.followup_queue(text, boolean, integer, integer), public.followup_stats() from public, anon;
grant execute on function public.followup_queue(text, boolean, integer, integer), public.followup_stats() to authenticated, service_role;
