-- 3.6 The audit log screen (D-17): filters, who did what to which record, and before and after
-- for the fields that changed only. Read with docs/DATABASE.md, "سجل التعديلات".
--
-- Security invoker: audit_log's RLS decides (the audit permission). Hidden values stay hidden:
-- the trigger already wrote "[hidden]" in their place (D-28).

-- Which screen area a table belongs to, for the filter chips.
create function public.audit_category(p_table text, p_action text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when p_action in ('login', 'reveal') then 'security'
    when p_table in ('receivables', 'payments', 'payment_allocations', 'payment_reversals', 'cash_closings') then 'finance'
    when p_table in ('customers', 'customer_identities', 'customer_phones', 'vehicles', 'properties', 'referral_sources') then 'customers'
    when p_table in ('policies', 'insurance_companies', 'insurance_types', 'vehicle_licenses', 'personal_licenses', 'license_types') then 'policies'
    when p_table in ('ledgers', 'paper_refs', 'documents') then 'archive'
    when p_table in ('staff', 'staff_invites', 'office_settings') then 'security'
    else 'other'
  end
$$;

-- p_category: all, finance, customers, policies, archive, security.
-- p_q: part of a staff member's name, a record number (P-00012, C-01842…), or a record id.
-- p_table + p_record: one record's history (its own "سجل التعديلات" tab).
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
language sql stable security invoker
set search_path = ''
as $$
  with q as (
    select nullif(btrim(p_q), '') as text,
      case when btrim(coalesce(p_q, '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then btrim(p_q)::uuid end as id
  ),
  matched as (
    select a.*,
      public.audit_category(a.table_name, a.action) as cat,
      coalesce(
        a.new_data ->> 'number', a.old_data ->> 'number',
        a.new_data ->> 'username', a.old_data ->> 'username',
        case when a.table_name = 'payment_reversals' then (select p.number from public.payments p where p.id = (a.new_data ->> 'payment_id')::uuid) end,
        case when a.table_name = 'payment_allocations' then (select p.number from public.payments p where p.id = (a.new_data ->> 'payment_id')::uuid) end,
        case when a.table_name = 'cash_closings' then a.new_data ->> 'date' end,
        case when a.table_name in ('customer_phones', 'vehicles', 'properties', 'customer_identities')
          then (select c.number from public.customers c where c.id = coalesce(a.new_data ->> 'customer_id', a.old_data ->> 'customer_id')::uuid) end
      ) as ref
    from public.audit_log a, q
    where (p_category is null or p_category = 'all' or public.audit_category(a.table_name, a.action) = p_category)
      and (p_staff is null or a.staff_id = p_staff)
      and (p_table is null or a.table_name = p_table)
      and (p_record is null or a.record_id = p_record)
      and (p_from is null or a.at >= (p_from::timestamp at time zone 'Asia/Hebron'))
      and (p_to is null or a.at < ((p_to + 1)::timestamp at time zone 'Asia/Hebron'))
      and (q.id is null or a.record_id = q.id)
  ),
  named as (
    select m.*, public.staff_name(m.staff_id) as who from matched m
  ),
  searched as (
    -- By the name shown (staff_name, so it works without the staff permission too).
    select n.* from named n, q
    where q.text is null or q.id is not null
      or upper(n.ref) = upper(q.text)
      or public.normalize_ar(n.who) like '%' || public.normalize_ar(q.text) || '%'
  )
  select s.id, s.at, s.table_name, s.record_id, s.action, s.cat, s.changed_fields,
    -- Before and after: on an update, only what changed; on an insert, the new row without the
    -- bookkeeping columns.
    case when s.action in ('update', 'archive') then
      (select jsonb_object_agg(k, s.old_data -> k) from unnest(s.changed_fields) k where s.old_data ? k)
    end,
    case
      when s.action in ('update', 'archive') then
        (select jsonb_object_agg(k, s.new_data -> k) from unnest(s.changed_fields) k where s.new_data ? k)
      else s.new_data - array['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'name_norm', 'archived_at',
        'archived_by', 'archive_reason', 'phone_norm', 'plate_norm', 'search_text']
    end,
    s.reason, s.staff_id, s.who, s.ref,
    count(*) over ()
  from searched s
  order by s.at desc, s.id desc
  limit greatest(1, least(p_page_size, 200))
  offset (greatest(1, p_page) - 1) * greatest(1, least(p_page_size, 200))
$$;

revoke execute on function public.audit_category(text, text), public.audit_list(text, text, uuid, text, uuid, date, date, integer, integer)
  from public, anon;
grant execute on function public.audit_category(text, text), public.audit_list(text, text, uuid, text, uuid, date, date, integer, integer)
  to authenticated, service_role;
