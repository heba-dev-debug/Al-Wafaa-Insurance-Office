-- 7.5 The reports (R-14, D-37). Every report is a function: report_<key>(p jsonb) → jsonb
--   in:  { from, to, staff, type, company, state, page, size }   (each optional)
--   out: { total, rows: [...], totals: {...} }
-- One page at a time (size up to 1000, for the Excel export in 7.6). Amounts as text (D-15); times
-- as timestamptz (the screen shows them in Palestine time, D-12), dates as Palestine dates.
-- Security invoker: RLS decides what each person may see (finance reads money, etc.), and the
-- screen shows each report only to whoever has its permission.
-- The money reports read A's tables and views (payments, payment_reversals, receivable_balances).

-- The filters, read once: dates default to this month (Palestine time), page and size checked.
create function public.report_args(p jsonb)
returns table (d_from date, d_to date, staff uuid, type_id uuid, company_id uuid, state text, page_no integer, size integer)
language sql stable
set search_path = ''
as $$
  select
    coalesce(nullif(p ->> 'from', '')::date, date_trunc('month', public.today_hebron())::date),
    coalesce(nullif(p ->> 'to', '')::date, public.today_hebron()),
    nullif(p ->> 'staff', '')::uuid,
    nullif(p ->> 'type', '')::uuid,
    nullif(p ->> 'company', '')::uuid,
    nullif(p ->> 'state', ''),
    greatest(coalesce(nullif(p ->> 'page', '')::int, 1), 1),
    least(greatest(coalesce(nullif(p ->> 'size', '')::int, 50), 1), 1000)
$$;

-- ---------------------------------------------------------------------------
-- Money (finance)
-- ---------------------------------------------------------------------------

-- الدفعات اليومية والشهرية: each payment in the period, not reversed; totals per currency.
create function public.report_payments(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select pm.id, pm.number, pm.paid_at, c.number as customer_number,
           c.full_name as customer, pm.amount, pm.currency, pm.method, public.staff_name(pm.received_by) as received_by,
           (select concat_ws(' · ', 'دفتر ' || l.number, 'ص ' || r.page, 'سند ' || r.receipt_no)
              from public.paper_refs r join public.ledgers l on l.id = r.ledger_id
             where r.payment_id = pm.id and r.archived_at is null limit 1) as paper_ref
    from public.payments pm
    join public.customers c on c.id = pm.customer_id, a
    where (pm.paid_at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and (a.staff is null or pm.received_by = a.staff)
      and not exists (select 1 from public.payment_reversals v where v.payment_id = pm.id)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y) - 'amount' || jsonb_build_object('amount', y.amount::text)) from (
        select * from x order by paid_at desc, number desc
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(amount)::numeric(14, 2)::text as s from x group by currency) t), '{}')
  )
$$;

-- الذمم المستحقة والمتأخرة: open receivables due by the end of the period (state = overdue for late only).
create function public.report_receivables(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select b.id, b.number, c.number as customer_number, c.full_name as customer, b.description, b.due_on,
           b.amount, b.paid, b.remaining, b.currency, b.status, b.overdue_days
    from public.receivable_balances b
    join public.customers c on c.id = b.customer_id, a
    where b.archived_at is null and b.remaining > 0 and b.due_on <= a.d_to
      and (a.state is null or a.state = 'all' or b.status = a.state)
      and (a.staff is null or b.responsible_staff_id = a.staff)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y) - 'amount' - 'paid' - 'remaining'
                                      || jsonb_build_object('amount', y.amount::text, 'paid', y.paid::text, 'remaining', y.remaining::text))
                      from (select * from x order by due_on, number
                            offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(remaining)::numeric(14, 2)::text as s from x group by currency) t), '{}')
  )
$$;

-- الدفعات حسب الموظف: how much each staff member received in the period, per currency.
create function public.report_payments_by_staff(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select coalesce(public.staff_name(pm.received_by), '—') as staff, pm.currency, count(*) as payments, sum(pm.amount) as amount
    from public.payments pm, a
    where (pm.paid_at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and not exists (select 1 from public.payment_reversals v where v.payment_id = pm.id)
    group by 1, 2
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('staff', staff, 'currency', currency, 'payments', payments,
                                                          'amount', amount::numeric(14, 2)::text) order by staff, currency) from x), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(amount)::numeric(14, 2)::text as s from x group by currency) t), '{}')
  )
$$;

-- العمليات حسب شركة التأمين: policies starting in the period per company, count and premiums.
create function public.report_by_company(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select co.name as company, pol.currency, count(*) as policies, sum(pol.premium) as premiums,
           count(*) filter (where pol.renewed_from_id is not null) as renewals
    from public.policies pol
    join public.insurance_companies co on co.id = pol.company_id, a
    where pol.archived_at is null and pol.status <> 'draft'
      and pol.starts_on between a.d_from and a.d_to
      and (a.type_id is null or pol.type_id = a.type_id)
      and (a.company_id is null or pol.company_id = a.company_id)
    group by 1, 2
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('company', company, 'currency', currency, 'policies', policies,
                                                          'renewals', renewals, 'premiums', premiums::numeric(14, 2)::text)
                                       order by policies desc, company) from x), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(premiums)::numeric(14, 2)::text as s from x group by currency) t), '{}')
  )
$$;

-- ---------------------------------------------------------------------------
-- Documents and follow-up
-- ---------------------------------------------------------------------------

-- البوالص السارية والمنتهية: policies ending in the period, by state, type, company.
create function public.report_policies(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select pol.id, pol.number, c.full_name as customer, ty.name as type, co.name as company,
           pol.starts_on, pol.expires_on, pol.premium, pol.currency, pol.state, public.staff_name(pol.responsible_staff_id) as responsible
    from public.policies_with_state pol
    join public.customers c on c.id = pol.customer_id
    join public.insurance_types ty on ty.id = pol.type_id
    join public.insurance_companies co on co.id = pol.company_id, a
    where pol.archived_at is null and pol.expires_on between a.d_from and a.d_to
      and (a.state is null or a.state = 'all' or pol.state = a.state)
      and (a.type_id is null or pol.type_id = a.type_id)
      and (a.company_id is null or pol.company_id = a.company_id)
      and (a.staff is null or pol.responsible_staff_id = a.staff)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y) - 'premium' || jsonb_build_object('premium', y.premium::text)) from (
        select * from x order by expires_on, number
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(premium)::numeric(14, 2)::text as s from x group by currency) t), '{}')
  )
$$;

-- التجديدات: policies and licenses renewed in the period (the new one, with what it replaced).
create function public.report_renewals(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select 'بوليصة' as kind, n.number as ref, c.full_name as customer, o.expires_on as old_expires,
           n.expires_on as new_expires, (n.created_at at time zone 'Asia/Hebron')::date as renewed_on,
           public.staff_name(n.created_by) as by_staff
    from public.policies n join public.policies o on o.id = n.renewed_from_id
    join public.customers c on c.id = n.customer_id, a
    where n.archived_at is null and (n.created_at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and (a.staff is null or n.created_by = a.staff)
    union all
    select 'رخصة مركبة', v.plate, c.full_name, o.expires_on, n.expires_on, (n.created_at at time zone 'Asia/Hebron')::date,
           public.staff_name(n.created_by)
    from public.vehicle_licenses n join public.vehicle_licenses o on o.id = n.renewed_from_id
    join public.vehicles v on v.id = n.vehicle_id
    join public.customers c on c.id = n.customer_id, a
    where n.archived_at is null and (n.created_at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and (a.staff is null or n.created_by = a.staff)
    union all
    select t.name, null, c.full_name, o.expires_on, n.expires_on, (n.created_at at time zone 'Asia/Hebron')::date,
           public.staff_name(n.created_by)
    from public.personal_licenses n join public.personal_licenses o on o.id = n.renewed_from_id
    join public.license_types t on t.id = n.type_id
    join public.customers c on c.id = n.customer_id, a
    where n.archived_at is null and (n.created_at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and (a.staff is null or n.created_by = a.staff)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select * from x order by renewed_on desc, customer
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', '{}'::jsonb
  )
$$;

-- رخص المركبات والشخصية: licenses ending in the period, by state.
create function public.report_licenses(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select 'رخصة مركبة' as kind, v.plate as subject, c.full_name as customer, l.expires_on, l.state, l.number_last4 as last4,
           public.staff_name(l.responsible_staff_id) as responsible
    from public.vehicle_licenses_with_state l join public.vehicles v on v.id = l.vehicle_id
    join public.customers c on c.id = l.customer_id, a
    where l.archived_at is null and l.expires_on between a.d_from and a.d_to
      and (a.state is null or a.state = 'all' or l.state = a.state)
    union all
    select t.name, l.category, c.full_name, l.expires_on, l.state, l.number_last4, public.staff_name(l.responsible_staff_id)
    from public.personal_licenses_with_state l join public.license_types t on t.id = l.type_id
    join public.customers c on c.id = l.customer_id, a
    where l.archived_at is null and l.expires_on between a.d_from and a.d_to
      and (a.state is null or a.state = 'all' or l.state = a.state)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select * from x order by expires_on, customer
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', '{}'::jsonb
  )
$$;

-- اللي ما ردّوا على التنبيهات: messages sent in the period with no answer (link or phone).
create function public.report_no_reply(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select c.full_name as customer, d.kind_label as document, d.detail, d.expires_on, r.step_key as step,
           max(m.at) as sent_at, public.staff_name(f.assigned_to) as assigned
    from public.reminders r
    join public.message_attempts m on m.reminder_id = r.id and m.status in ('sent', 'delivered', 'read')
    join public.customers c on c.id = r.customer_id
    join public.expiring_documents d on d.subject_type = r.subject_type and d.subject_id = r.subject_id
    left join public.follow_up_tasks f on f.subject_type = r.subject_type and f.subject_id = r.subject_id and f.status <> 'closed', a
    where (m.at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and r.status in ('sent', 'delivered', 'read', 'no_reply')
      and (f.id is null or f.customer_replied_at is null)
      and (a.staff is null or f.assigned_to = a.staff)
    group by c.full_name, d.kind_label, d.detail, d.expires_on, r.step_key, f.assigned_to
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select * from x order by sent_at desc
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', '{}'::jsonb
  )
$$;

-- المتابعات والاتصالات: every contact logged in the period, with its outcome.
create function public.report_contacts(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select l.at, c.full_name as customer, l.kind, l.outcome, l.next_on, l.note,
           public.staff_name(l.staff_id) as staff
    from public.contact_logs l join public.customers c on c.id = l.customer_id, a
    where (l.at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
      and (a.staff is null or l.staff_id = a.staff)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select * from x order by at desc
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(outcome, n) from (select outcome, count(*) as n from x group by outcome) t), '{}')
  )
$$;

-- ---------------------------------------------------------------------------
-- Office
-- ---------------------------------------------------------------------------

-- العملاء: customers added in the period, with who referred them and how many documents.
create function public.report_customers(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select c.number, c.full_name as customer, c.area, rs.name as source, (c.created_at at time zone 'Asia/Hebron')::date as added_on,
           (select count(*) from public.policies pol where pol.customer_id = c.id and pol.archived_at is null) as policies,
           c.whatsapp_consent as consent
    from public.customers c
    left join public.referral_sources rs on rs.id = c.referral_source_id, a
    where c.archived_at is null and (c.created_at at time zone 'Asia/Hebron')::date between a.d_from and a.d_to
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select * from x order by added_on desc, number desc
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(coalesce(source, 'بدون مصدر'), n) from (
        select source, count(*) as n from x group by source) t), '{}')
  )
$$;

revoke execute on function
  public.report_args(jsonb),
  public.report_payments(jsonb), public.report_receivables(jsonb), public.report_payments_by_staff(jsonb),
  public.report_by_company(jsonb), public.report_policies(jsonb), public.report_renewals(jsonb),
  public.report_licenses(jsonb), public.report_no_reply(jsonb), public.report_contacts(jsonb), public.report_customers(jsonb)
from public, anon;
grant execute on function
  public.report_args(jsonb),
  public.report_payments(jsonb), public.report_receivables(jsonb), public.report_payments_by_staff(jsonb),
  public.report_by_company(jsonb), public.report_policies(jsonb), public.report_renewals(jsonb),
  public.report_licenses(jsonb), public.report_no_reply(jsonb), public.report_contacts(jsonb), public.report_customers(jsonb)
to authenticated, service_role;
