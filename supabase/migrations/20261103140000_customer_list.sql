-- 4.1 The customers list: search, filters, sorting and one page at a time, in the database (D-35, D-36).
-- Runs as the caller (security invoker), so RLS decides who sees what (D-24).
--
-- One search box finds a customer by any of: name (any spelling, D-34), phone (any written form,
-- D-13), customer number (C-01842 or 1842), or plate (all or part of it).
-- Filters: all | consent | no_consent | has_vehicle. More come with their tables (policies,
-- receivables, follow-ups). Sort: number | name | created, asc | desc.

create function public.customer_list(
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
      -- LIKE patterns: what was typed is matched as text, never as wildcards.
      replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      public.normalize_phone(p_q) as phone_q,
      public.normalize_plate(p_q) as digits,
      upper(btrim(p_q)) as upper_q
  ),
  found as (
    select c.*
    from public.customers c, term t
    where c.archived_at is null
      and (
        t.raw is null
        or c.name_norm like '%' || t.name_q || '%'
        or c.number = t.upper_q
        -- «1842» or «C1842» finds C-01842.
        or (t.digits is not null and length(t.digits) <= 7 and t.upper_q ~ '^C?-?[0-9]+$'
            and c.number = 'C-' || lpad(ltrim(t.digits, '0'), greatest(5, length(ltrim(t.digits, '0'))), '0'))
        or (t.phone_q is not null and exists (
              select 1 from public.customer_phones p
              where p.customer_id = c.id and p.archived_at is null and p.phone = t.phone_q))
        or (length(t.digits) >= 4 and exists (
              select 1 from public.vehicles v
              where v.customer_id = c.id and v.archived_at is null and v.plate_norm like '%' || t.digits || '%'))
      )
      and case p_filter
            when 'consent' then c.whatsapp_consent
            when 'no_consent' then not c.whatsapp_consent
            when 'has_vehicle' then exists (
              select 1 from public.vehicles v where v.customer_id = c.id and v.archived_at is null)
            else true
          end
  )
  select
    f.id,
    f.number,
    f.full_name,
    ph.phone,
    f.area,
    r.name,
    coalesce(vc.n, 0)::integer,
    f.whatsapp_consent,
    f.created_at,
    count(*) over ()
  from found f
  left join lateral (
    select p.phone from public.customer_phones p
    where p.customer_id = f.id and p.archived_at is null
    order by p.is_primary desc, p.created_at
    limit 1
  ) ph on true
  left join lateral (
    select count(*) as n from public.vehicles v where v.customer_id = f.id and v.archived_at is null
  ) vc on true
  left join public.referral_sources r on r.id = f.referral_source_id
  order by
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
$$;

revoke execute on function public.customer_list(text, text, text, text, integer, integer) from public, anon;
grant execute on function public.customer_list(text, text, text, text, integer, integer) to authenticated, service_role;
