-- Names are found by their words, in order, with anything between them: «خالد حمدان» finds
-- «خالد يوسف حمدان», «محمد حسن» finds «محمد حسن علي» and «محمد علي حسن» (D-34). Before, only the
-- exact run of letters matched, so a name typed without the father's name found nobody.
-- Same change in every place a name is searched: the customers list, the policies list, the
-- advanced search (policies and payments) and the quick search at the top.
--
-- The quick search also brings a customer's payments now (by name, customer number or phone),
-- each with its date, amount, number and paper receipt, and lists up to 15 customers, so
-- similar names all show and the person picks the right one.

-- A LIKE pattern from what was typed: normalized, LIKE's own symbols escaped, each space a «%».
create function public.name_pattern(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select replace(replace(replace(replace(public.normalize_ar(p), '\', '\\'), '%', '\%'), '_', '\_'), ' ', '%')
$$;

grant execute on function public.name_pattern(text) to authenticated, service_role;

create or replace function public.customer_list(
  p_q text default null,
  p_filter text default 'all',
  p_sort text default 'number',
  p_dir text default 'desc',
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  number text,
  full_name text,
  phone text,
  area text,
  referral text,
  vehicles integer,
  whatsapp_consent boolean,
  created_at timestamptz,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with term as (
    select
      nullif(btrim(p_q), '') as raw,
      public.name_pattern(p_q) as name_q,
      public.normalize_phone(p_q) as phone_q,
      public.normalize_plate(p_q) as digits,
      upper(btrim(p_q)) as upper_q
  ),
  number_q as (
    select case
      when t.upper_q ~ '^C-[0-9]+$' then t.upper_q
      when t.upper_q ~ '^C?-?[0-9]{1,7}$' then
        'C-' || lpad(ltrim(t.digits, '0'), greatest(5, length(ltrim(t.digits, '0'))), '0')
    end as n
    from term t
  ),
  -- rank 0 = exact (number, whole phone), 1 = partial (name, part of a plate).
  hits as (
    select c.id, 1 as rank from public.customers c, term t where t.raw is null
    union all
    select c.id, 0 from public.customers c, number_q q where q.n is not null and c.number = q.n
    union all
    select c.id, 1 from public.customers c, term t
      where t.raw is not null and t.name_q is not null and c.name_norm like '%' || t.name_q || '%'
    union all
    select p.customer_id, 0 from public.customer_phones p, term t
      where t.phone_q is not null and p.phone = t.phone_q and p.archived_at is null
    union all
    select v.customer_id, 1 from public.vehicles v, term t
      where length(t.digits) >= 4 and v.plate_norm like '%' || t.digits || '%' and v.archived_at is null
  ),
  best as (
    select h.id, min(h.rank) as rank from hits h group by h.id
  ),
  found as (
    select c.id, c.number, c.full_name, c.name_norm, c.area, c.referral_source_id, c.whatsapp_consent, c.created_at, b.rank
    from best b
    join public.customers c on c.id = b.id
    where c.archived_at is null
      and case p_filter
            when 'consent' then c.whatsapp_consent
            when 'no_consent' then not c.whatsapp_consent
            when 'has_vehicle' then exists (
              select 1 from public.vehicles v where v.customer_id = c.id and v.archived_at is null)
            else true
          end
  ),
  page as (
    select f.* from found f
    order by
      f.rank,
      case when p_sort = 'name' and p_dir = 'asc' then f.name_norm end asc,
      case when p_sort = 'name' and p_dir = 'desc' then f.name_norm end desc,
      case when p_sort = 'created' and p_dir = 'asc' then f.created_at end asc,
      case when p_sort = 'created' and p_dir = 'desc' then f.created_at end desc,
      -- Numbers sort as numbers, so C-100000 comes after C-99999.
      case when p_sort not in ('name', 'created') and p_dir = 'asc' then length(f.number) end asc,
      case when p_sort not in ('name', 'created') and p_dir = 'asc' then f.number end asc,
      case when p_sort not in ('name', 'created') and p_dir <> 'asc' then length(f.number) end desc,
      case when p_sort not in ('name', 'created') and p_dir <> 'asc' then f.number end desc,
      f.id
    offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
    limit least(greatest(p_page_size, 1), 100)
  ),
  total as (select count(*) as n from found)
  select
    pg.id,
    pg.number,
    pg.full_name,
    ph.phone,
    pg.area,
    r.name,
    coalesce(vc.n, 0)::integer,
    pg.whatsapp_consent,
    pg.created_at,
    tt.n
  from page pg
  cross join total tt
  left join lateral (
    select p.phone from public.customer_phones p
    where p.customer_id = pg.id and p.archived_at is null
    order by p.is_primary desc, p.created_at
    limit 1
  ) ph on true
  left join lateral (
    select count(*) as n from public.vehicles v where v.customer_id = pg.id and v.archived_at is null
  ) vc on true
  left join public.referral_sources r on r.id = pg.referral_source_id
  order by
    pg.rank,
    case when p_sort = 'name' and p_dir = 'asc' then pg.name_norm end asc,
    case when p_sort = 'name' and p_dir = 'desc' then pg.name_norm end desc,
    case when p_sort = 'created' and p_dir = 'asc' then pg.created_at end asc,
    case when p_sort = 'created' and p_dir = 'desc' then pg.created_at end desc,
    case when p_sort not in ('name', 'created') and p_dir = 'asc' then length(pg.number) end asc,
    case when p_sort not in ('name', 'created') and p_dir = 'asc' then pg.number end asc,
    case when p_sort not in ('name', 'created') and p_dir <> 'asc' then length(pg.number) end desc,
    case when p_sort not in ('name', 'created') and p_dir <> 'asc' then pg.number end desc,
    pg.id
$$;

create or replace function public.policy_list(
  p_q text default null,
  p_state text default 'active',
  p_type uuid default null,
  p_company uuid default null,
  p_staff uuid default null,
  p_expires_before date default null,
  p_sort text default 'expires',
  p_dir text default 'asc',
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  number text,
  customer_id uuid,
  customer_number text,
  customer_name text,
  type_name text,
  company_name text,
  subject text,
  expires_on date,
  premium text,
  currency text,
  remaining text,
  state text,
  days_left integer,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with term as (
    select
      nullif(btrim(p_q), '') as raw,
      public.name_pattern(p_q) as name_q,
      upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g')) as number_q,
      public.normalize_plate(p_q) as digits
  ),
  found as (
    select p.*, c.number as cust_number, c.full_name as cust_name
    from public.policies_with_state p
    join public.customers c on c.id = p.customer_id
    cross join term t
    where p.archived_at is null
      and (p_state = 'all' or p.state = p_state or (p_state = 'live' and p.state in ('active', 'expiring')))
      and (p_type is null or p.type_id = p_type)
      and (p_company is null or p.company_id = p_company)
      and (p_staff is null or p.responsible_staff_id = p_staff)
      and (p_expires_before is null or p.expires_on <= p_expires_before)
      and (
        t.raw is null
        or (length(t.number_q) >= 2 and p.number_norm like '%' || t.number_q || '%')
        or (t.name_q is not null and c.name_norm like '%' || t.name_q || '%')
        or (length(t.digits) >= 4 and exists (
              select 1 from public.vehicles v where v.id = p.vehicle_id and v.plate_norm like '%' || t.digits || '%'))
      )
  ),
  page as (
    select f.* from found f
    order by
      case when p_sort = 'expires' and p_dir = 'asc' then f.expires_on end asc,
      case when p_sort = 'expires' and p_dir = 'desc' then f.expires_on end desc,
      case when p_sort = 'customer' and p_dir = 'asc' then f.cust_name end asc,
      case when p_sort = 'customer' and p_dir = 'desc' then f.cust_name end desc,
      case when p_sort = 'premium' and p_dir = 'asc' then f.premium end asc,
      case when p_sort = 'premium' and p_dir = 'desc' then f.premium end desc,
      f.id
    offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
    limit least(greatest(p_page_size, 1), 100)
  ),
  total as (select count(*) as n from found)
  select
    pg.id, pg.number, pg.customer_id, pg.cust_number, pg.cust_name,
    ty.name, co.name,
    coalesce(v.plate, nullif(concat_ws('، ', pr.address, pr.area), '')),
    -- Money as text, never a JS number (D-15).
    pg.expires_on, pg.premium::text, pg.currency,
    case when (select public.has_permission('finance')) then
      (select coalesce(sum(b.remaining), 0)::numeric(14, 2)::text from public.receivable_balances b
       where b.policy_id = pg.id and b.archived_at is null)
    end,
    pg.state, pg.days_left, tt.n
  from page pg
  cross join total tt
  join public.insurance_types ty on ty.id = pg.type_id
  join public.insurance_companies co on co.id = pg.company_id
  left join public.vehicles v on v.id = pg.vehicle_id
  left join public.properties pr on pr.id = pg.property_id
  order by
    case when p_sort = 'expires' and p_dir = 'asc' then pg.expires_on end asc,
    case when p_sort = 'expires' and p_dir = 'desc' then pg.expires_on end desc,
    case when p_sort = 'customer' and p_dir = 'asc' then pg.cust_name end asc,
    case when p_sort = 'customer' and p_dir = 'desc' then pg.cust_name end desc,
    case when p_sort = 'premium' and p_dir = 'asc' then pg.premium end asc,
    case when p_sort = 'premium' and p_dir = 'desc' then pg.premium end desc,
    pg.id
$$;

create or replace function public.advanced_policies(p jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with a as (
    select
      public.name_pattern(p ->> 'name') as name_q,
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

create or replace function public.advanced_payments(p jsonb)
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
      public.name_pattern(p ->> 'customer') as name_q,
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

create or replace function public.search_all(p_q text)
returns table (kind text, id uuid, title text, subtitle text, target uuid, page integer)
language sql stable security invoker
set search_path = ''
as $$
  with t as (
    select
      nullif(btrim(p_q), '') as raw,
      public.name_pattern(p_q) as name_q,
      public.normalize_phone(p_q) as phone_q,
      public.normalize_plate(p_q) as digits,
      upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g')) as code_q,
      public.tidy_receipt_no(p_q) as receipt_q,
      -- «دفتر 7 ص 32», «7/32», «د7 ص32»: the ledger number and the page.
      (regexp_match(translate(coalesce(p_q, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '^\s*(?:دفتر|د)?\s*(\d{1,4})\s*(?:/|ص|صفحة|-)\s*(\d{1,5})\s*$')) as ledger_page
  ),
  -- The customers the words point to (name, number or phone): their payments come below too.
  matched as (
    select c.id, c.number, c.full_name
    from public.customers c, t
    where t.raw is not null and c.archived_at is null
      and (
        (length(t.name_q) >= 2 and c.name_norm like '%' || t.name_q || '%')
        or c.number = upper(t.raw)
        or (t.phone_q is not null and exists (
              select 1 from public.customer_phones ph where ph.customer_id = c.id and ph.phone = t.phone_q and ph.archived_at is null))
      )
  ),
  customers(kind, id, title, subtitle, target, page, rn) as (
    select 'customer'::text as kind, c.id, c.full_name as title,
           concat_ws(' · ', c.number, (select ph.phone from public.customer_phones ph
                                       where ph.customer_id = c.id and ph.archived_at is null
                                       order by ph.is_primary desc, ph.created_at limit 1)) as subtitle,
           c.id as target, null::integer as page,
           row_number() over (order by (c.number = upper(t.raw)) desc, c.full_name) as rn
    from matched c, t
  ),
  vehicles(kind, id, title, subtitle, target, page, rn) as (
    select 'vehicle', v.id, v.plate, concat_ws(' · ', nullif(concat_ws(' ', v.make, v.model, v.year::text), ''), c.full_name),
           c.id, null::integer, row_number() over (order by v.plate)
    from public.vehicles v join public.customers c on c.id = v.customer_id, t
    where length(t.digits) >= 4 and v.archived_at is null and v.plate_norm like '%' || t.digits || '%'
  ),
  policies(kind, id, title, subtitle, target, page, rn) as (
    select 'policy', p.id, p.number, concat_ws(' · ', c.full_name, ty.name), p.id, null::integer,
           row_number() over (order by p.expires_on desc)
    from public.policies p
    join public.customers c on c.id = p.customer_id
    join public.insurance_types ty on ty.id = p.type_id, t
    where length(t.code_q) >= 3 and p.archived_at is null and p.number_norm like '%' || t.code_q || '%'
  ),
  licenses(kind, id, title, subtitle, target, page, rn) as (
    select 'vehicle_license', l.id, 'رخصة مركبة ' || v.plate, concat_ws(' · ', c.full_name, '•••• ' || l.number_last4), l.id, null::integer,
           row_number() over (order by l.expires_on desc)
    from public.vehicle_licenses l
    join public.vehicles v on v.id = l.vehicle_id
    join public.customers c on c.id = l.customer_id, t
    where l.archived_at is null and l.status not in ('renewed', 'cancelled')
      and ((length(t.digits) >= 4 and v.plate_norm like '%' || t.digits || '%')
           or (length(t.code_q) between 4 and 30 and l.number_last4 = right(t.code_q, 4)))
    union all
    select 'personal_license', l.id, ty.name, concat_ws(' · ', c.full_name, '•••• ' || l.number_last4), l.id, null::integer,
           row_number() over (order by l.expires_on desc)
    from public.personal_licenses l
    join public.license_types ty on ty.id = l.type_id
    join public.customers c on c.id = l.customer_id, t
    where l.archived_at is null and l.status not in ('renewed', 'cancelled')
      and length(t.code_q) between 4 and 30 and l.number_last4 = right(t.code_q, 4)
  ),
  -- A payment by its number or receipt (exact, first), or the matched customers' latest payments.
  -- Title: the amount and when it was paid; subtitle: whose, its number, the paper receipt,
  -- and «مصحّحة» when it was reversed.
  payments(kind, id, title, subtitle, target, page, rn) as (
    select 'payment', p.id,
           concat_ws(' · ', p.currency || ' ' || p.amount::text, to_char(p.paid_at at time zone 'Asia/Hebron', 'DD/MM/YYYY HH24:MI')),
           concat_ws(' · ', c.full_name, p.number, 'سند ' || r.receipt_no,
                     case when exists (select 1 from public.payment_reversals x where x.payment_id = p.id) then 'مصحّحة' end),
           p.id, null::integer,
           row_number() over (order by (upper(p.number) = upper(t.raw) or upper(replace(p.number, '-', '')) = t.code_q
                                        or (t.receipt_q is not null and r.receipt_no = t.receipt_q)) is true desc,
                                       p.paid_at desc)
    from public.payments p
    join public.customers c on c.id = p.customer_id
    left join public.paper_refs r on r.payment_id = p.id and r.archived_at is null, t
    where t.raw is not null
      and (upper(p.number) = upper(t.raw) or upper(replace(p.number, '-', '')) = t.code_q
           or (t.receipt_q is not null and r.receipt_no = t.receipt_q)
           or p.customer_id in (select m.id from matched m))
  ),
  ledgers(kind, id, title, subtitle, target, page, rn) as (
    select 'ledger', l.id, format('دفتر %s · ص %s', l.number, t.ledger_page[2]),
           nullif(concat_ws(' · ', l.label, case l.kind when 'receipts' then 'سندات' when 'policies' then 'بوالص' else 'غيره' end), ''),
           l.id, t.ledger_page[2]::integer, row_number() over (order by l.kind)
    from public.ledgers l, t
    where t.ledger_page is not null and l.archived_at is null and l.number = t.ledger_page[1]::integer
  )
  select kind, id, title, subtitle, target, page from customers where rn <= 15
  union all select kind, id, title, subtitle, target, page from vehicles where rn <= 5
  union all select kind, id, title, subtitle, target, page from policies where rn <= 5
  union all select kind, id, title, subtitle, target, page from licenses where rn <= 5
  union all select kind, id, title, subtitle, target, page from payments where rn <= 10
  union all select kind, id, title, subtitle, target, page from ledgers where rn <= 5
$$;

-- The payment page (5.3) also says when the payment was entered and by whom, besides the day
-- it was paid: a payment typed in today for yesterday shows both.
create or replace function public.payment_detail(p_payment uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'number', p.number,
    'amount', p.amount::text,
    'currency', p.currency,
    'method', p.method,
    'method_details', p.method_details,
    'paid_at', p.paid_at,
    'payer_kind', p.payer_kind,
    'payer_name', p.payer_name,
    'payer_relation', p.payer_relation,
    'payer_phone', p.payer_phone,
    'is_credit', p.is_credit,
    'note', p.note,
    'replaces_payment_id', p.replaces_payment_id,
    'customer', jsonb_build_object('id', c.id, 'number', c.number, 'name', c.full_name),
    'received_by', public.staff_name(p.received_by),
    -- When it was typed into the system and by whom (paid_at is when the money came in).
    'entered_at', p.created_at,
    'entered_by', public.staff_name(p.created_by),
    'allocations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'receivable_id', r.id, 'number', r.number, 'description', r.description,
        'amount', a.amount::text, 'remaining_now', b.remaining::text
      ) order by r.due_on, r.number)
      from public.payment_allocations a
      join public.receivables r on r.id = a.receivable_id
      join public.receivable_balances b on b.id = r.id
      where a.payment_id = p.id
    ), '[]'::jsonb),
    'paper_ref', (
      select jsonb_build_object('ledger_number', l.number, 'ledger_label', l.label, 'page', pr.page, 'line', pr.line,
        'receipt_no', pr.receipt_no)
      from public.paper_refs pr
      join public.ledgers l on l.id = pr.ledger_id
      where pr.payment_id = p.id and pr.archived_at is null
      limit 1
    ),
    'reversal', (
      select jsonb_build_object('reason', v.reason, 'at', v.created_at, 'by', public.staff_name(v.created_by))
      from public.payment_reversals v
      where v.payment_id = p.id
    ),
    'customer_remaining', (
      select coalesce(cb.remaining, 0)::text from public.customer_balances cb
      where cb.customer_id = p.customer_id and cb.currency = p.currency
    )
  )
  from public.payments p
  join public.customers c on c.id = p.customer_id
  where p.id = p_payment
$$;

-- The customer's timeline: a payment carries its id (in detail), so the line opens its page.
create or replace function public.customer_timeline(p_customer uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.at desc), '[]')
  from (
    select * from (
      select 'payment' as kind, p.paid_at as at, p.number as ref, p.amount::text as amount, p.currency,
             exists (select 1 from public.payment_reversals v where v.payment_id = p.id) as reversed,
             p.id::text as detail, public.staff_name(p.received_by) as staff
      from public.payments p where p.customer_id = p_customer
      union all
      select 'contact', c.at, null, null, null, false, c.outcome, public.staff_name(c.staff_id)
      from public.contact_logs c where c.customer_id = p_customer
      union all
      select 'whatsapp_' || m.kind, m.at, null, null, null, false, m.status, public.staff_name(m.staff_id)
      from public.message_attempts m where m.customer_id = p_customer
      union all
      select case when pol.renewed_from_id is null then 'policy_new' else 'policy_renewed' end, pol.created_at,
             pol.number, null, null, false, ty.name, public.staff_name(pol.created_by)
      from public.policies pol join public.insurance_types ty on ty.id = pol.type_id
      where pol.customer_id = p_customer and pol.archived_at is null
    ) u
    order by u.at desc
    limit 20
  ) t
$$;
