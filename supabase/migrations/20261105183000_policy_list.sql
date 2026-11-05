-- 4.6 The policies list: search, state, filters, sorting and one page at a time, in the database
-- (D-35, D-36). Security invoker, so RLS decides (D-24). Same shape as customer_list (4.1).
--
-- Search: policy number, customer name (any spelling, D-34), or plate (all or part).
-- State (D-20): active | expiring | expired | awaiting_renewal | draft | renewed | cancelled | all.
-- Amounts come back as text (D-15). "remaining" comes from A's receivable_balances, and only for staff with finance; for anyone
-- else it is null, never a 0 that looks paid (D-24).

create function public.policy_list(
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
      replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g')) as number_q,
      public.normalize_plate(p_q) as digits
  ),
  found as (
    select p.*, c.number as cust_number, c.full_name as cust_name
    from public.policies_with_state p
    join public.customers c on c.id = p.customer_id
    cross join term t
    where p.archived_at is null
      and (p_state = 'all' or p.state = p_state)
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

-- How many policies in each state, for the chips above the list (all states at once, D-35).
create function public.policy_state_counts()
returns table (state text, n bigint)
language sql stable security invoker
set search_path = ''
as $$
  select p.state, count(*) from public.policies_with_state p where p.archived_at is null group by p.state
$$;

revoke execute on function public.policy_list(text, text, uuid, uuid, uuid, date, text, text, integer, integer),
  public.policy_state_counts() from public, anon;
grant execute on function public.policy_list(text, text, uuid, uuid, uuid, date, text, text, integer, integer),
  public.policy_state_counts() to authenticated, service_role;
