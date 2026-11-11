-- 7.2 Advanced search (R-13): several criteria together, in two tabs — policies with their
-- customers, and payments. One page at a time (D-35), Arabic names in any spelling (D-34).
-- Security invoker: RLS decides (payments only with finance, and so on).
--
-- staff_options(): the active staff's names, for the "staff member" filter. Staff RLS shows each
-- person only their own row; a name alone isn't private between colleagues (as staff_name()).

create function public.staff_options()
returns table (id uuid, name text)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.name from public.staff s
  where s.is_active and s.archived_at is null and public.current_staff_id() is not null
  order by s.name
$$;

-- Policies and customers. p: name, phone, customer_number, policy_number, plate, type, company,
-- starts_from, starts_to, expires_from, expires_to, premium_min, premium_max, state, staff,
-- source, page, size.
create function public.advanced_policies(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (
    select
      replace(replace(replace(public.normalize_ar(p ->> 'name'), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      public.normalize_phone(p ->> 'phone') as phone_q,
      nullif(upper(btrim(p ->> 'customer_number')), '') as cust_no,
      nullif(upper(regexp_replace(coalesce(p ->> 'policy_number', ''), '[^0-9A-Za-z]', '', 'g')), '') as pol_no,
      nullif(public.normalize_plate(p ->> 'plate'), '') as plate_q,
      nullif(p ->> 'type', '')::uuid as type_id,
      nullif(p ->> 'company', '')::uuid as company_id,
      nullif(p ->> 'starts_from', '')::date as s_from,
      nullif(p ->> 'starts_to', '')::date as s_to,
      nullif(p ->> 'expires_from', '')::date as e_from,
      nullif(p ->> 'expires_to', '')::date as e_to,
      case when coalesce(p ->> 'premium_min', '') ~ '^\d{1,12}(\.\d{1,2})?$' then (p ->> 'premium_min')::numeric end as pr_min,
      case when coalesce(p ->> 'premium_max', '') ~ '^\d{1,12}(\.\d{1,2})?$' then (p ->> 'premium_max')::numeric end as pr_max,
      nullif(p ->> 'state', '') as state,
      nullif(p ->> 'staff', '')::uuid as staff,
      nullif(p ->> 'source', '')::uuid as source,
      greatest(coalesce(nullif(p ->> 'page', '')::int, 1), 1) as page_no,
      least(greatest(coalesce(nullif(p ->> 'size', '')::int, 50), 1), 200) as size
  ),
  x as (
    select pol.id, pol.number, pol.customer_id, c.number as customer_number, c.full_name as customer,
           ty.name as type, co.name as company, v.plate, pol.starts_on, pol.expires_on, pol.premium, pol.currency, pol.state,
           public.staff_name(pol.responsible_staff_id) as responsible
    from public.policies_with_state pol
    join public.customers c on c.id = pol.customer_id
    join public.insurance_types ty on ty.id = pol.type_id
    join public.insurance_companies co on co.id = pol.company_id
    left join public.vehicles v on v.id = pol.vehicle_id, a
    where pol.archived_at is null
      and (a.name_q is null or length(a.name_q) < 2 or c.name_norm like '%' || a.name_q || '%')
      and (a.phone_q is null or exists (select 1 from public.customer_phones ph
                                         where ph.customer_id = c.id and ph.phone = a.phone_q and ph.archived_at is null))
      and (a.cust_no is null or c.number = a.cust_no)
      and (a.pol_no is null or pol.number_norm like '%' || a.pol_no || '%')
      and (a.plate_q is null or v.plate_norm like '%' || a.plate_q || '%')
      and (a.type_id is null or pol.type_id = a.type_id)
      and (a.company_id is null or pol.company_id = a.company_id)
      and (a.s_from is null or pol.starts_on >= a.s_from)
      and (a.s_to is null or pol.starts_on <= a.s_to)
      and (a.e_from is null or pol.expires_on >= a.e_from)
      and (a.e_to is null or pol.expires_on <= a.e_to)
      and (a.pr_min is null or pol.premium >= a.pr_min)
      and (a.pr_max is null or pol.premium <= a.pr_max)
      and (a.state is null or a.state = 'all' or pol.state = a.state)
      and (a.staff is null or pol.responsible_staff_id = a.staff)
      and (a.source is null or c.referral_source_id = a.source or pol.referral_source_id = a.source)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y) - 'premium' || jsonb_build_object('premium', y.premium::text)) from (
        select * from x order by expires_on desc, number
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]')
  )
$$;

-- Payments. p: number, receipt, amount_min, amount_max, from, to, method, staff, customer, page, size.
create function public.advanced_payments(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (
    select
      nullif(upper(btrim(p ->> 'number')), '') as pay_no,
      public.tidy_receipt_no(p ->> 'receipt') as receipt,
      case when coalesce(p ->> 'amount_min', '') ~ '^\d{1,12}(\.\d{1,2})?$' then (p ->> 'amount_min')::numeric end as a_min,
      case when coalesce(p ->> 'amount_max', '') ~ '^\d{1,12}(\.\d{1,2})?$' then (p ->> 'amount_max')::numeric end as a_max,
      nullif(p ->> 'from', '')::date as d_from,
      nullif(p ->> 'to', '')::date as d_to,
      nullif(p ->> 'method', '') as method,
      nullif(p ->> 'staff', '')::uuid as staff,
      replace(replace(replace(public.normalize_ar(p ->> 'customer'), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      greatest(coalesce(nullif(p ->> 'page', '')::int, 1), 1) as page_no,
      least(greatest(coalesce(nullif(p ->> 'size', '')::int, 50), 1), 200) as size
  ),
  x as (
    select pm.id, pm.number, pm.paid_at, pm.customer_id, c.full_name as customer, pm.amount, pm.currency, pm.method,
           public.staff_name(pm.received_by) as received_by,
           r.receipt_no, l.number as ledger_number, r.page as ledger_page,
           exists (select 1 from public.payment_reversals v where v.payment_id = pm.id) as reversed
    from public.payments pm
    join public.customers c on c.id = pm.customer_id
    left join public.paper_refs r on r.payment_id = pm.id and r.archived_at is null
    left join public.ledgers l on l.id = r.ledger_id, a
    where (a.pay_no is null or upper(pm.number) = a.pay_no or upper(replace(pm.number, '-', '')) = replace(a.pay_no, '-', ''))
      and (a.receipt is null or r.receipt_no = a.receipt)
      and (a.a_min is null or pm.amount >= a.a_min)
      and (a.a_max is null or pm.amount <= a.a_max)
      and (a.d_from is null or (pm.paid_at at time zone 'Asia/Hebron')::date >= a.d_from)
      and (a.d_to is null or (pm.paid_at at time zone 'Asia/Hebron')::date <= a.d_to)
      and (a.method is null or pm.method = a.method)
      and (a.staff is null or pm.received_by = a.staff)
      and (a.name_q is null or length(a.name_q) < 2 or c.name_norm like '%' || a.name_q || '%')
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(to_jsonb(y) - 'amount' || jsonb_build_object('amount', y.amount::text)) from (
        select * from x order by paid_at desc, number desc
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(amount)::numeric(14, 2)::text as s from x where not reversed group by currency) t), '{}')
  )
$$;

revoke execute on function public.staff_options(), public.advanced_policies(jsonb), public.advanced_payments(jsonb) from public, anon;
grant execute on function public.staff_options(), public.advanced_policies(jsonb), public.advanced_payments(jsonb) to authenticated, service_role;
