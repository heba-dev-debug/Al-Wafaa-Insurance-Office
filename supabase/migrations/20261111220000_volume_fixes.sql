-- 10.4 The volume test (npm run test:volume, 100,000 customers) found three lists over two
-- seconds. Same results and signatures; only the work moved:
-- * audit_list: an index on the area, and the query built from the filters in use (plpgsql).
-- * advanced_policies and report_payments: the staff name and the paper reference only for the
--   rows on the page (they ran for every row in the period), and the report's dates use the
--   paid_at index.

-- The area as a stored column: under RLS an index on audit_category(...) can't be used (the
-- function isn't leakproof), but text = on a column can.
alter table public.audit_log add column category text generated always as (public.audit_category(table_name, action)) stored;
create index audit_log_category_idx on public.audit_log (category, at);

-- audit_list as plpgsql: the query is built from the filters in use only, so each case gets its
-- own plan (no filter: the newest 50 by at; an area: audit_log_category_idx; one record:
-- audit_log_record_idx), and the count is its own query.
drop function public.audit_list(text, text, uuid, text, uuid, date, date, integer, integer);
create function public.audit_list(
  p_category text default 'all',
  p_q text default null,
  p_staff uuid default null,
  p_table text default null,
  p_record uuid default null,
  p_from date default null,
  p_to date default null,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id bigint,
  at timestamptz,
  table_name text,
  record_id uuid,
  action text,
  category text,
  changed_fields text[],
  before jsonb,
  after jsonb,
  reason text,
  staff_id uuid,
  staff_name text,
  record_ref text,
  total bigint
)
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_text text := nullif(btrim(p_q), '');
  v_id uuid;
  v_staff_ids uuid[];
  v_payment_ids uuid[];
  v_customer_ids uuid[];
  v_size integer := greatest(1, least(coalesce(p_page_size, 50), 200));
  v_offset integer := (greatest(1, coalesce(p_page, 1)) - 1) * greatest(1, least(coalesce(p_page_size, 50), 200));
  w text := 'true';
  v_total bigint;
begin
  if v_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_id := v_text::uuid;
    v_text := null;
  end if;
  if v_text is not null then
    -- What the text can point at, looked up once instead of per audit row.
    v_staff_ids := public.staff_ids_named(v_text);
    select coalesce(array_agg(p.id), '{}') into v_payment_ids from public.payments p where upper(p.number) = upper(v_text);
    select coalesce(array_agg(c.id), '{}') into v_customer_ids from public.customers c where upper(c.number) = upper(v_text);
  end if;

  if p_category is not null and p_category <> 'all' then
    w := w || ' and a.category = $1';
  end if;
  if p_staff is not null then w := w || ' and a.staff_id = $2'; end if;
  if p_table is not null then w := w || ' and a.table_name = $3'; end if;
  if p_record is not null then w := w || ' and a.record_id = $4'; end if;
  if p_from is not null then w := w || $w$ and a.at >= ($5::timestamp at time zone 'Asia/Hebron')$w$; end if;
  if p_to is not null then w := w || $w$ and a.at < (($6 + 1)::timestamp at time zone 'Asia/Hebron')$w$; end if;
  if v_id is not null then w := w || ' and a.record_id = $7'; end if;
  if v_text is not null then
    -- The same refs record_ref shows: the row's own number or username, a closing's date, the
    -- payment of a reversal or split, the customer of a phone, vehicle, property or ID.
    w := w || $w$ and (
      upper(coalesce(a.new_data ->> 'number', a.old_data ->> 'number', a.new_data ->> 'username', a.old_data ->> 'username')) = upper($8)
      or (a.table_name = 'cash_closings' and a.new_data ->> 'date' = $8)
      or (a.table_name in ('payment_reversals', 'payment_allocations') and (a.new_data ->> 'payment_id')::uuid = any ($10))
      or (a.table_name in ('customer_phones', 'vehicles', 'properties', 'customer_identities')
        and coalesce(a.new_data ->> 'customer_id', a.old_data ->> 'customer_id')::uuid = any ($11))
      or a.staff_id = any ($9))$w$;
  end if;

  execute 'select count(*) from public.audit_log a where ' || w
    into v_total
    using p_category, p_staff, p_table, p_record, p_from, p_to, v_id, v_text, v_staff_ids, v_payment_ids, v_customer_ids;

  return query execute $q$
    with page as (
      select a.id from public.audit_log a where $q$ || w || $q$
      order by a.at desc, a.id desc limit $12 offset $13
    )
    select a.id, a.at, a.table_name, a.record_id, a.action, a.category, a.changed_fields,
      -- Before and after: on an update, only what changed; on an insert, the new row without
      -- the bookkeeping columns.
      case when a.action in ('update', 'archive') then
        (select jsonb_object_agg(k, a.old_data -> k) from unnest(a.changed_fields) k where a.old_data ? k)
      end,
      case
        when a.action in ('update', 'archive') then
          (select jsonb_object_agg(k, a.new_data -> k) from unnest(a.changed_fields) k where a.new_data ? k)
        else a.new_data - array['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'name_norm', 'archived_at',
          'archived_by', 'archive_reason', 'phone_norm', 'plate_norm', 'search_text']
      end,
      a.reason, a.staff_id, public.staff_name(a.staff_id),
      coalesce(
        a.new_data ->> 'number', a.old_data ->> 'number',
        a.new_data ->> 'username', a.old_data ->> 'username',
        case when a.table_name in ('payment_reversals', 'payment_allocations')
          then (select p.number from public.payments p where p.id = (a.new_data ->> 'payment_id')::uuid) end,
        case when a.table_name = 'cash_closings' then a.new_data ->> 'date' end,
        case when a.table_name in ('customer_phones', 'vehicles', 'properties', 'customer_identities')
          then (select c.number from public.customers c where c.id = coalesce(a.new_data ->> 'customer_id', a.old_data ->> 'customer_id')::uuid) end
      ),
      $14::bigint
    from page pg
    join public.audit_log a on a.id = pg.id
    order by a.at desc, a.id desc
  $q$
    using p_category, p_staff, p_table, p_record, p_from, p_to, v_id, v_text, v_staff_ids, v_payment_ids, v_customer_ids,
      v_size, v_offset, v_total;
end;
$$;

revoke execute on function public.audit_list(text, text, uuid, text, uuid, date, date, integer, integer) from public, anon;
grant execute on function public.audit_list(text, text, uuid, text, uuid, date, date, integer, integer) to authenticated, service_role;

create or replace function public.advanced_policies(p jsonb)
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
           pol.responsible_staff_id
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
    'rows', coalesce((select jsonb_agg(
        to_jsonb(y) - 'premium' - 'responsible_staff_id'
          || jsonb_build_object('premium', y.premium::text, 'responsible', public.staff_name(y.responsible_staff_id))
        order by y.expires_on desc, y.number) from (
        select * from x order by expires_on desc, number
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]')
  )
$$;

create or replace function public.report_payments(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (select * from public.report_args(p)),
  x as (
    select pm.id, pm.number, pm.paid_at, c.number as customer_number,
           c.full_name as customer, pm.amount, pm.currency, pm.method, pm.received_by
    from public.payments pm
    join public.customers c on c.id = pm.customer_id, a
    where pm.paid_at >= (a.d_from::timestamp at time zone 'Asia/Hebron')
      and pm.paid_at < ((a.d_to + 1)::timestamp at time zone 'Asia/Hebron')
      and (a.staff is null or pm.received_by = a.staff)
      and not exists (select 1 from public.payment_reversals v where v.payment_id = pm.id)
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(
        to_jsonb(y) - 'amount' - 'received_by'
          || jsonb_build_object(
            'amount', y.amount::text,
            'received_by', public.staff_name(y.received_by),
            'paper_ref', (select concat_ws(' · ', 'دفتر ' || l.number, 'ص ' || r.page, 'سند ' || r.receipt_no)
                            from public.paper_refs r join public.ledgers l on l.id = r.ledger_id
                           where r.payment_id = y.id and r.archived_at is null limit 1))
        order by y.paid_at desc, y.number desc) from (
        select * from x order by paid_at desc, number desc
        offset ((select page_no from a) - 1) * (select size from a) limit (select size from a)) y), '[]'),
    'totals', coalesce((select jsonb_object_agg(currency, s) from (
        select currency, sum(amount)::numeric(14, 2)::text as s from x group by currency) t), '{}')
  )
$$;
