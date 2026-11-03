-- 4.1 customer_list(), faster on 50,000 customers (D-35: lists open in under 2 seconds, 10.4).
-- Same arguments and columns as 20261103140000_customer_list.sql. What changed:
--   * Each way of searching is its own indexed query (name trigram, number, phone, plate trigram),
--     joined with union, instead of one OR with EXISTS that couldn't use the indexes.
--   * The main phone and vehicle count are looked up for the page's rows only, not every match.
--   * Exact matches (the customer number, the whole phone) come first.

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
      replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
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

-- Sorting the whole list by number without reading every row.
create index customers_number_order_idx on public.customers (length(number), number) where archived_at is null;
