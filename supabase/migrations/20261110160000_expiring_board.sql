-- 7.4 «الوثائق والرخص اللي قرّبت تنتهي» (R-12): policies and licenses together, by what needs
-- doing. Security invoker: RLS decides (policies, licenses, followup).
--
-- Filters (p_days: the window, 7 / 14 / 30):
--   soon        live, ending within p_days
--   expired     still active past its end, not renewed
--   unconfirmed a message went out, and no answer: not by link, not by phone
--   needs_call  a follow-up is waiting for today
--   renewed     renewed in the last 30 days (the old document, with its new end)

create function public.expiring_board(
  p_filter text default 'soon',
  p_days integer default 30,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  subject_type text,
  subject_id uuid,
  customer_id uuid,
  customer_name text,
  kind_label text,
  detail text,
  expires_on date,
  days_left integer,
  status text,
  answer text,
  messages_sent integer,
  replied boolean,
  task_id uuid,
  task_status text,
  renewed_on date,
  new_expires_on date,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with t as (select public.today_hebron() as d, greatest(least(p_days, 90), 1) as w),
  renewal as (
    select 'policy'::text as subject_type, n.renewed_from_id as old_id, (n.created_at at time zone 'Asia/Hebron')::date as on_day, n.expires_on
    from public.policies n where n.renewed_from_id is not null and n.archived_at is null
    union all
    select 'vehicle_license', n.renewed_from_id, (n.created_at at time zone 'Asia/Hebron')::date, n.expires_on
    from public.vehicle_licenses n where n.renewed_from_id is not null and n.archived_at is null
    union all
    select 'personal_license', n.renewed_from_id, (n.created_at at time zone 'Asia/Hebron')::date, n.expires_on
    from public.personal_licenses n where n.renewed_from_id is not null and n.archived_at is null
  ),
  base as (
    select d.subject_type, d.subject_id, d.customer_id, c.full_name, d.kind_label, d.detail, d.expires_on,
           d.expires_on - t.d as days_left, d.status,
           (select l.answered from public.confirmation_links l
            where l.subject_type = d.subject_type and l.subject_id = d.subject_id and l.answered is not null
            order by l.answered_at desc limit 1) as answer,
           (select count(*)::int from public.reminders r
            where r.subject_type = d.subject_type and r.subject_id = d.subject_id
              and r.status in ('sent', 'delivered', 'read', 'no_reply', 'confirmed', 'renewal_requested')) as sent,
           f.id as task_id, f.status as task_status, f.due_on, f.customer_replied_at,
           rn.on_day as renewed_on, rn.expires_on as new_expires_on
    from public.expiring_documents d
    join public.customers c on c.id = d.customer_id
    cross join t
    left join lateral (
      select f2.* from public.follow_up_tasks f2
      where f2.subject_type = d.subject_type and f2.subject_id = d.subject_id
      order by (f2.status <> 'closed') desc, f2.created_at desc limit 1
    ) f on true
    left join renewal rn on rn.subject_type = d.subject_type and rn.old_id = d.subject_id
    where case p_filter
      when 'soon' then d.status in ('active', 'awaiting_renewal') and d.expires_on between t.d and t.d + t.w
      when 'expired' then d.status in ('active', 'awaiting_renewal') and d.expires_on < t.d
      when 'unconfirmed' then d.status in ('active', 'awaiting_renewal') and d.expires_on <= t.d + t.w
      when 'needs_call' then f.status is not null and f.status <> 'closed' and f.due_on <= t.d
      when 'renewed' then d.status = 'renewed' and rn.on_day >= t.d - 30
      else false
    end
  ),
  found as (
    select * from base b
    where p_filter <> 'unconfirmed' or (b.sent > 0 and b.answer is null and b.customer_replied_at is null)
  ),
  total as (select count(*) as n from found)
  select f.subject_type, f.subject_id, f.customer_id, f.full_name, f.kind_label, f.detail, f.expires_on, f.days_left,
         f.status, f.answer, f.sent, f.customer_replied_at is not null, f.task_id, f.task_status,
         f.renewed_on, f.new_expires_on, tt.n
  from found f cross join total tt
  order by case when p_filter = 'renewed' then f.renewed_on end desc nulls last, f.expires_on, f.subject_id
  offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
  limit least(greatest(p_page_size, 1), 100)
$$;

-- The numbers above the board, for the same window: each list's own total (not its rows, which
-- stop at a page).
create function public.expiring_board_stats(p_days integer default 30)
returns table (soon bigint, expired bigint, unconfirmed bigint, needs_call bigint, renewed bigint)
language sql stable security invoker
set search_path = ''
as $$
  select
    coalesce((select b.total from public.expiring_board('soon', p_days, 1, 1) b limit 1), 0),
    coalesce((select b.total from public.expiring_board('expired', p_days, 1, 1) b limit 1), 0),
    coalesce((select b.total from public.expiring_board('unconfirmed', p_days, 1, 1) b limit 1), 0),
    coalesce((select b.total from public.expiring_board('needs_call', p_days, 1, 1) b limit 1), 0),
    coalesce((select b.total from public.expiring_board('renewed', p_days, 1, 1) b limit 1), 0)
$$;

revoke execute on function public.expiring_board(text, integer, integer, integer), public.expiring_board_stats(integer) from public, anon;
grant execute on function public.expiring_board(text, integer, integer, integer), public.expiring_board_stats(integer) to authenticated, service_role;
