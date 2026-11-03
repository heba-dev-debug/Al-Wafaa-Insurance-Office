-- 5.8 The customer statement (R-7): every receivable, payment and correction from the first day,
-- oldest first, with the balance after each line computed here (D-15, D-36).
--
-- * The balance runs per currency over all lines, before any filter, so a filtered view still
--   shows the true balance after each line.
-- * A reversed payment stays on the statement, shown as such, and never counts: its line has no
--   balance, and the reversal line under it (with the reason, who and when) leaves the balance
--   as it was. So the last balance always equals customer_balances: remaining − credit.
-- * Archived receivables were mistakes, not debts: they're left out.
-- * A receivable's line is when it was recorded (created_at); a payment's is when it was paid,
--   and its reversal sits right under it (shown with the time it was reversed).
-- Security invoker: RLS (finance) decides. Amounts as text.

create function public.customer_statement(
  p_customer uuid,
  p_kind text default 'all',
  p_from date default null,
  p_to date default null,
  p_method text default null,
  p_staff uuid default null,
  p_page integer default 1,
  p_page_size integer default 100
)
returns table (
  at timestamptz,
  kind text,
  id uuid,
  ref text,
  description text,
  allocations text,
  currency text,
  debit text,
  credit text,
  balance_after text,
  method text,
  method_details jsonb,
  payer_kind text,
  payer_name text,
  payer_relation text,
  staff_name text,
  reason text,
  paper_ref jsonb,
  payment_id uuid,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with lines as (
    select r.created_at as at, r.created_at as sort_at, 1 as ord, 0 as sub, 'receivable'::text as kind, r.id, r.number as ref, r.description,
      null::text as allocations, r.currency::text as currency, r.amount as debit, null::numeric as credit, true as counts,
      null::text as method, null::jsonb as method_details, null::text as payer_kind, null::text as payer_name,
      null::text as payer_relation, r.created_by as staff_id, null::text as reason, null::uuid as payment_id,
      (select jsonb_build_object('ledger_number', l.number, 'page', pr.page, 'line', pr.line, 'receipt_no', pr.receipt_no)
         from public.paper_refs pr join public.ledgers l on l.id = pr.ledger_id
         where pr.receivable_id = r.id and pr.archived_at is null order by pr.created_at limit 1) as paper_ref
    from public.receivables r
    where r.customer_id = p_customer and r.archived_at is null

    union all

    select p.paid_at, p.paid_at, 2, 0, case when v.id is null then 'payment' else 'reversed_payment' end, p.id, p.number, p.note,
      (select string_agg(rv.number, '، ' order by rv.due_on, rv.number)
         from public.payment_allocations a join public.receivables rv on rv.id = a.receivable_id
         where a.payment_id = p.id),
      p.currency::text, null, p.amount, v.id is null,
      p.method, p.method_details, p.payer_kind, p.payer_name, p.payer_relation, p.received_by, null, p.id,
      (select jsonb_build_object('ledger_number', l.number, 'page', pr.page, 'line', pr.line, 'receipt_no', pr.receipt_no)
         from public.paper_refs pr join public.ledgers l on l.id = pr.ledger_id
         where pr.payment_id = p.id and pr.archived_at is null order by pr.created_at limit 1)
    from public.payments p
    left join public.payment_reversals v on v.payment_id = p.id
    where p.customer_id = p_customer

    union all

    select v.created_at, p.paid_at, 2, 1, 'reversal', v.id, p.number, null, null, p.currency::text, null, null, false,
      p.method, null, null, null, null, v.created_by, v.reason, p.id, null
    from public.payment_reversals v
    join public.payments p on p.id = v.payment_id
    where p.customer_id = p_customer
  ),
  running as (
    select l.*,
      sum(case when l.counts then coalesce(l.debit, 0) - coalesce(l.credit, 0) else 0 end)
        over (partition by l.currency order by l.sort_at, l.ord, l.ref, l.sub, l.id rows unbounded preceding) as balance
    from lines l
  ),
  shown as (
    select r.*
    from running r
    where case coalesce(p_kind, 'all')
        when 'payments' then r.kind in ('payment', 'reversed_payment')
        when 'receivables' then r.kind = 'receivable'
        when 'corrections' then r.kind in ('reversed_payment', 'reversal')
        else true
      end
      and (p_from is null or (r.at at time zone 'Asia/Hebron')::date >= p_from)
      and (p_to is null or (r.at at time zone 'Asia/Hebron')::date <= p_to)
      and (p_method is null or r.method = p_method)
      and (p_staff is null or r.staff_id = p_staff)
  )
  select
    s.at, s.kind, s.id, s.ref, s.description, s.allocations, s.currency,
    s.debit::numeric(14, 2)::text, s.credit::numeric(14, 2)::text,
    case when s.kind = 'reversed_payment' then null else s.balance::numeric(14, 2)::text end,
    s.method, s.method_details, s.payer_kind, s.payer_name, s.payer_relation,
    public.staff_name(s.staff_id), s.reason, s.paper_ref, s.payment_id,
    count(*) over () as total
  from shown s
  order by s.sort_at, s.ord, s.ref, s.sub, s.id
  limit least(greatest(coalesce(p_page_size, 100), 1), 500)
  offset (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_page_size, 100), 1), 500)
$$;

-- The numbers at the top of the statement, one row per currency the customer has used.
create function public.customer_statement_totals(p_customer uuid)
returns table (
  currency text,
  due text,
  paid text,
  remaining text,
  credit text,
  balance text,
  payments bigint,
  reversals bigint,
  first_payment_at timestamptz,
  last_payment_at timestamptz
)
language sql stable security invoker
set search_path = ''
as $$
  with pays as (
    select p.currency::text as currency,
      count(*) filter (where v.id is null) as payments,
      count(v.id) as reversals,
      min(p.paid_at) filter (where v.id is null) as first_at,
      max(p.paid_at) filter (where v.id is null) as last_at
    from public.payments p
    left join public.payment_reversals v on v.payment_id = p.id
    where p.customer_id = p_customer
    group by p.currency
  )
  select
    coalesce(b.currency, x.currency)::text,
    coalesce(b.due, 0)::text, coalesce(b.paid, 0)::text, coalesce(b.remaining, 0)::text, coalesce(b.credit, 0)::text,
    (coalesce(b.remaining, 0) - coalesce(b.credit, 0))::numeric(14, 2)::text,
    coalesce(x.payments, 0), coalesce(x.reversals, 0), x.first_at, x.last_at
  from (select * from public.customer_balances cb where cb.customer_id = p_customer) b
  full join pays x on x.currency = b.currency
  order by 1
$$;

revoke execute on function
  public.customer_statement(uuid, text, date, date, text, uuid, integer, integer),
  public.customer_statement_totals(uuid)
from public, anon;

grant execute on function
  public.customer_statement(uuid, text, date, date, text, uuid, integer, integer),
  public.customer_statement_totals(uuid)
to authenticated, service_role;
