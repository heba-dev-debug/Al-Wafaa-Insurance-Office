-- #91: audit_list hit the statement timeout on ~154,000 audit rows. It worked out each row's
-- record_ref (subqueries on payments and customers), the staff name and count(*) over () for
-- every row before limit 50. Now: the filters run on audit_log alone, the count is its own
-- query, the page is taken by at desc, and only the page's rows get the ref, the name and
-- before/after. Same signature and same results.

-- has_permission() is plpgsql, so as a bare policy it ran once per row. In a sub-select it runs
-- once per query (an InitPlan).
drop policy audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated
  using ((select public.has_permission('audit')));

-- The staff whose shown name contains the text, for the search box. Security definer like
-- staff_name(), so it works without the staff permission, and only for signed-in staff.
create function public.staff_ids_named(p_text text)
returns uuid[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(s.id), '{}')
  from public.staff s
  where public.current_staff_id() is not null
    and public.normalize_ar(s.name) like '%' || public.normalize_ar(p_text) || '%'
$$;

revoke execute on function public.staff_ids_named(text) from public, anon;
grant execute on function public.staff_ids_named(text) to authenticated, service_role;

create or replace function public.audit_list(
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
language sql stable security invoker
set search_path = ''
as $$
  with q as (
    select t.text, t.id,
      -- What the text can point at, looked up once instead of per audit row.
      case when t.text is not null and t.id is null then public.staff_ids_named(t.text) end as staff_ids,
      case when t.text is not null and t.id is null then
        (select coalesce(array_agg(p.id), '{}') from public.payments p where upper(p.number) = upper(t.text)) end as payment_ids,
      case when t.text is not null and t.id is null then
        (select coalesce(array_agg(c.id), '{}') from public.customers c where upper(c.number) = upper(t.text)) end as customer_ids,
      greatest(1, least(p_page_size, 200)) as size
    from (
      select nullif(btrim(p_q), '') as text,
        case when btrim(coalesce(p_q, '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then btrim(p_q)::uuid end as id
    ) t
  ),
  base as (
    select a.id, a.at
    from public.audit_log a, q
    where (p_category is null or p_category = 'all' or public.audit_category(a.table_name, a.action) = p_category)
      and (p_staff is null or a.staff_id = p_staff)
      and (p_table is null or a.table_name = p_table)
      and (p_record is null or a.record_id = p_record)
      and (p_from is null or a.at >= (p_from::timestamp at time zone 'Asia/Hebron'))
      and (p_to is null or a.at < ((p_to + 1)::timestamp at time zone 'Asia/Hebron'))
      and (q.id is null or a.record_id = q.id)
      and (q.text is null or q.id is not null
        -- The same refs record_ref shows: the row's own number or username, a closing's date,
        -- the payment of a reversal or split, the customer of a phone, vehicle, property or ID.
        or upper(coalesce(a.new_data ->> 'number', a.old_data ->> 'number',
          a.new_data ->> 'username', a.old_data ->> 'username')) = upper(q.text)
        or (a.table_name = 'cash_closings' and a.new_data ->> 'date' = q.text)
        or (a.table_name in ('payment_reversals', 'payment_allocations')
          and (a.new_data ->> 'payment_id')::uuid = any (q.payment_ids))
        or (a.table_name in ('customer_phones', 'vehicles', 'properties', 'customer_identities')
          and coalesce(a.new_data ->> 'customer_id', a.old_data ->> 'customer_id')::uuid = any (q.customer_ids))
        or a.staff_id = any (q.staff_ids))
  ),
  total as (select count(*) as n from base),
  page as (
    select b.id from base b, q
    order by b.at desc, b.id desc
    limit (select size from q)
    offset (greatest(1, p_page) - 1) * (select size from q)
  )
  select a.id, a.at, a.table_name, a.record_id, a.action,
    public.audit_category(a.table_name, a.action),
    a.changed_fields,
    -- Before and after: on an update, only what changed; on an insert, the new row without the
    -- bookkeeping columns.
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
    (select n from total)
  from page pg
  join public.audit_log a on a.id = pg.id
  order by a.at desc, a.id desc
$$;
