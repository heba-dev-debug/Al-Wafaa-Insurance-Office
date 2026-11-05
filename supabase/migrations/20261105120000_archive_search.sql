-- 5.6 The archive screen: the ledgers, and finding a paper reference by ledger, page, receipt
-- number or customer, with the record it points at (D-29). Read with docs/DATABASE.md,
-- "الأرشيف والملفات".
--
-- Security invoker: RLS decides (archive or followup sees ledgers and references; the linked
-- payment, receivable or customer shows only to whoever may see it, else its columns are null).
-- Amounts as text (D-15).

-- Every ledger still in use (or all, with p_all), newest first, with how many references and
-- the last page written.
create function public.ledger_list(p_all boolean default false)
returns table (
  id uuid,
  kind text,
  number integer,
  label text,
  started_on date,
  ended_on date,
  notes text,
  archived_at timestamptz,
  refs bigint,
  last_page integer
)
language sql stable security invoker
set search_path = ''
as $$
  select l.id, l.kind, l.number, l.label, l.started_on, l.ended_on, l.notes, l.archived_at,
    count(r.id), max(r.page)
  from public.ledgers l
  left join public.paper_refs r on r.ledger_id = l.id and r.archived_at is null
  where p_all or l.archived_at is null
  group by l.id
  order by l.archived_at is not null, l.kind, l.number desc
$$;

-- Paper references matching every filter given, by ledger, page and line. p_receipt matches the
-- whole receipt number (Arabic digits too); p_customer is part of the name or the customer number.
-- With no filter at all, nothing (the screen asks for one first).
create function public.paper_ref_search(
  p_ledger uuid default null,
  p_page integer default null,
  p_receipt text default null,
  p_customer text default null,
  p_page_no integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  ledger_id uuid,
  ledger_kind text,
  ledger_number integer,
  ledger_label text,
  page integer,
  line integer,
  receipt_no text,
  entry_date date,
  note text,
  kind text,
  record_id uuid,
  record_ref text,
  customer_id uuid,
  customer_number text,
  customer_name text,
  amount text,
  currency text,
  reversed boolean,
  photo_id uuid,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with refs as (
    select r.*,
      case
        when r.payment_id is not null then 'payment'
        when r.receivable_id is not null then 'receivable'
        when r.customer_id is not null then 'customer'
        when r.policy_id is not null then 'policy'
        when r.vehicle_license_id is not null then 'vehicle_license'
        else 'personal_license'
      end as kind,
      coalesce(r.payment_id, r.receivable_id, r.customer_id, r.policy_id, r.vehicle_license_id, r.personal_license_id) as record_id
    from public.paper_refs r
    where r.archived_at is null
      and (p_ledger is not null or p_page is not null or public.tidy_receipt_no(p_receipt) is not null
           or public.normalize_ar(p_customer) is not null)
      and (p_ledger is null or r.ledger_id = p_ledger)
      and (p_page is null or r.page = p_page)
      and (public.tidy_receipt_no(p_receipt) is null or r.receipt_no = public.tidy_receipt_no(p_receipt))
  ),
  linked as (
    select refs.*,
      coalesce(p.number, rv.number, c0.number) as record_ref,
      coalesce(p.customer_id, rv.customer_id, refs.customer_id) as cust_id,
      coalesce(p.amount, rv.amount) as amt,
      coalesce(p.currency, rv.currency) as cur,
      p.id is not null and exists (select 1 from public.payment_reversals v where v.payment_id = p.id) as reversed
    from refs
    left join public.payments p on p.id = refs.payment_id
    left join public.receivables rv on rv.id = refs.receivable_id
    left join public.customers c0 on c0.id = refs.customer_id
  ),
  matched as (
    select linked.*, c.number as cust_number, c.full_name as cust_name
    from linked
    left join public.customers c on c.id = linked.cust_id
    where public.normalize_ar(p_customer) is null
       or c.name_norm like '%' || public.normalize_ar(p_customer) || '%'
       or c.number = upper(btrim(p_customer))
  )
  select m.id, m.ledger_id, l.kind, l.number, l.label, m.page, m.line, m.receipt_no, m.entry_date, m.note,
    m.kind, m.record_id, m.record_ref, m.cust_id, m.cust_number, m.cust_name,
    m.amt::numeric(14, 2)::text, m.cur::text, m.reversed,
    -- The page's photo (5.7): a file on any reference of the same ledger page.
    (select d.id from public.documents d
       join public.paper_refs pr on pr.id = d.paper_ref_id
       where pr.ledger_id = m.ledger_id and pr.page = m.page and d.archived_at is null
       order by d.created_at desc limit 1),
    count(*) over ()
  from matched m
  join public.ledgers l on l.id = m.ledger_id
  order by l.number desc, m.page, m.line nulls last, m.receipt_no, m.created_at
  limit greatest(1, least(p_page_size, 200))
  offset (greatest(1, p_page_no) - 1) * greatest(1, least(p_page_size, 200))
$$;

revoke execute on function public.ledger_list(boolean), public.paper_ref_search(uuid, integer, text, text, integer, integer)
  from public, anon;
grant execute on function public.ledger_list(boolean), public.paper_ref_search(uuid, integer, text, text, integer, integer)
  to authenticated, service_role;
