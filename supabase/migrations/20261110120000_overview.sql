-- 7.3 «لوحة الأرقام» for the manager (R-12): customers, documents by state and by how soon they
-- expire, follow-up waiting, escalated, messages waiting to be sent. The money numbers come from
-- A's finance_stats() and the latest changes from audit_list(), on the page.
--
-- Counted in the database, never by fetching rows (D-35). Security invoker: each part counts only
-- what RLS lets the person see, so a part the person can't open comes back as 0.

create function public.overview_stats()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with t as (select public.today_hebron() as d),
  docs as (
    select d.subject_type, d.status, d.expires_on, t.d as today
    from public.expiring_documents d, t
  ),
  p as (select * from docs where subject_type = 'policy'),
  l as (select * from docs where subject_type <> 'policy'),
  f as (
    select f.status, f.due_on, f.manager_escalated_at, f.renewal_requested_at
    from public.follow_up_tasks f where f.status <> 'closed'
  )
  select jsonb_build_object(
    'customers', (select count(*) from public.customers c where c.archived_at is null),
    'policies', jsonb_build_object(
      'active', (select count(*) from p where status = 'active' and expires_on >= today),
      'expired', (select count(*) from p where status = 'active' and expires_on < today),
      'awaiting_renewal', (select count(*) from p where status = 'awaiting_renewal'),
      'within_2', (select count(*) from p where status = 'active' and expires_on between today and today + 2),
      'within_7', (select count(*) from p where status = 'active' and expires_on between today and today + 7),
      'within_30', (select count(*) from p where status = 'active' and expires_on between today and today + 30),
      'renewed_month', (select count(*) from public.policies x, t
                         where x.renewed_from_id is not null and x.archived_at is null
                           and (x.created_at at time zone 'Asia/Hebron')::date >= date_trunc('month', t.d)::date)
    ),
    'licenses', jsonb_build_object(
      'active', (select count(*) from l where status = 'active' and expires_on >= today),
      'expired', (select count(*) from l where status = 'active' and expires_on < today),
      'within_7', (select count(*) from l where status = 'active' and expires_on between today and today + 7),
      'within_30', (select count(*) from l where status = 'active' and expires_on between today and today + 30)
    ),
    'followup', jsonb_build_object(
      'due_today', (select count(*) from f, t where f.due_on <= t.d),
      'escalated', (select count(*) from f where status = 'escalated'),
      'to_manager', (select count(*) from f where manager_escalated_at is not null),
      'renew_requested', (select count(*) from f where renewal_requested_at is not null)
    ),
    'messages', jsonb_build_object(
      'ready', (select count(*) from public.reminders r, t where r.status in ('ready', 'scheduled') and r.scheduled_for <= t.d)
    )
  )
$$;

revoke execute on function public.overview_stats() from public, anon;
grant execute on function public.overview_stats() to authenticated, service_role;
