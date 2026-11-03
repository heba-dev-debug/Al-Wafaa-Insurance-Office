-- 5.1-5.2 What the money screens read: the receivables list, the numbers above it, a customer's
-- open receivables for the payment form, and one payment for its receipt (5.3).
-- All security invoker: RLS (finance) decides. Amounts come back as text ("1250.00"), never as
-- JSON numbers, so the browser never does float arithmetic on them (D-15).

-- One page of receivables. p_filter: open (default: anything left), overdue, partial, unpaid,
-- paid, all. p_sort: due (oldest due first), remaining (biggest first), number (newest first).
-- p_q: a receivable number (R-8102 or 8102), or part of a customer's name or number.
create function public.receivable_list(
  p_q text default null,
  p_filter text default 'open',
  p_sort text default 'due',
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  number text,
  customer_id uuid,
  customer_number text,
  customer_name text,
  policy_id uuid,
  description text,
  amount text,
  paid text,
  remaining text,
  currency text,
  due_on date,
  status text,
  overdue_days integer,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with term as (
    select
      nullif(btrim(p_q), '') as raw,
      upper(btrim(p_q)) as upper_q,
      replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      public.normalize_plate(p_q) as digits
  ),
  matched as (
    select b.*, c.number as c_number, c.full_name as c_name
    from public.receivable_balances b
    join public.customers c on c.id = b.customer_id
    cross join term t
    where b.archived_at is null
      and case coalesce(p_filter, 'open')
        when 'all' then true
        when 'paid' then b.status = 'paid'
        when 'overdue' then b.status = 'overdue'
        when 'partial' then b.status = 'partial'
        when 'unpaid' then b.status = 'unpaid'
        else b.status <> 'paid'
      end
      and (
        t.raw is null
        or b.number = t.upper_q
        or (t.digits is not null and b.number = 'R-' || lpad(ltrim(t.digits, '0'), greatest(5, length(ltrim(t.digits, '0'))), '0'))
        or c.number = t.upper_q
        or (t.name_q is not null and c.name_norm like '%' || t.name_q || '%')
      )
  )
  select
    m.id, m.number, m.customer_id, m.c_number, m.c_name, m.policy_id, m.description,
    m.amount::text, m.paid::text, m.remaining::text, m.currency::text, m.due_on, m.status, m.overdue_days,
    count(*) over () as total
  from matched m
  order by
    case when p_sort = 'remaining' then m.remaining end desc nulls last,
    case when p_sort = 'number' then m.created_at end desc nulls last,
    m.due_on, m.created_at, m.number
  limit least(greatest(coalesce(p_page_size, 50), 1), 200)
  offset (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_page_size, 50), 1), 200)
$$;

-- The numbers above the list, one row per currency that has anything. "This week" and "this
-- month" are in Palestine time (D-12).
create function public.finance_stats()
returns table (
  currency text,
  open_total text,
  open_count bigint,
  overdue_total text,
  overdue_customers bigint,
  due_week_total text,
  collected_month text,
  payments_today bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with today as (
    select public.today_hebron() as d,
      (date_trunc('month', now() at time zone 'Asia/Hebron') at time zone 'Asia/Hebron') as month_start,
      (public.today_hebron()::timestamp at time zone 'Asia/Hebron') as day_start
  ),
  owed as (
    select b.currency,
      sum(b.remaining) filter (where b.remaining > 0) as open_total,
      count(*) filter (where b.remaining > 0) as open_count,
      sum(b.remaining) filter (where b.status = 'overdue') as overdue_total,
      count(distinct b.customer_id) filter (where b.status = 'overdue') as overdue_customers,
      sum(b.remaining) filter (where b.remaining > 0 and b.due_on between t.d and t.d + 6) as due_week_total
    from public.receivable_balances b, today t
    where b.archived_at is null
    group by b.currency
  ),
  collected as (
    select p.currency,
      sum(p.amount) filter (where p.paid_at >= t.month_start) as collected_month,
      count(*) filter (where p.paid_at >= t.day_start) as payments_today
    from public.payments p, today t
    where p.paid_at >= least(t.month_start, t.day_start)
      and not exists (select 1 from public.payment_reversals v where v.payment_id = p.id)
    group by p.currency
  )
  select
    coalesce(o.currency, c.currency)::text,
    coalesce(o.open_total, 0)::numeric(14, 2)::text,
    coalesce(o.open_count, 0),
    coalesce(o.overdue_total, 0)::numeric(14, 2)::text,
    coalesce(o.overdue_customers, 0),
    coalesce(o.due_week_total, 0)::numeric(14, 2)::text,
    coalesce(c.collected_month, 0)::numeric(14, 2)::text,
    coalesce(c.payments_today, 0)
  from owed o
  full join collected c on c.currency = o.currency
  order by 1
$$;

-- A customer's receivables that still have something left, oldest due first (the payment form).
create function public.customer_open_receivables(p_customer uuid)
returns table (
  id uuid,
  number text,
  description text,
  amount text,
  paid text,
  remaining text,
  currency text,
  due_on date,
  status text,
  overdue_days integer
)
language sql stable security invoker
set search_path = ''
as $$
  select b.id, b.number, b.description, b.amount::text, b.paid::text, b.remaining::text, b.currency::text,
    b.due_on, b.status, b.overdue_days
  from public.receivable_balances b
  where b.customer_id = p_customer and b.archived_at is null and b.remaining > 0
  order by b.due_on, b.created_at, b.number
$$;

-- A colleague's display name, for "مستلم: سمر" on receipts and statements. Staff RLS shows each
-- person only their own row; a name alone isn't private between colleagues.
create function public.staff_name(p_staff uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select s.name from public.staff s where s.id = p_staff and public.current_staff_id() is not null
$$;

-- One payment with everything its receipt shows (5.3): the customer, who paid and who received,
-- the splits with what each receivable had left after, the paper reference, and any reversal.
create function public.payment_detail(p_payment uuid)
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

revoke execute on function
  public.staff_name(uuid),
  public.receivable_list(text, text, text, integer, integer),
  public.finance_stats(),
  public.customer_open_receivables(uuid),
  public.payment_detail(uuid)
from public, anon;

grant execute on function
  public.staff_name(uuid),
  public.receivable_list(text, text, text, integer, integer),
  public.finance_stats(),
  public.customer_open_receivables(uuid),
  public.payment_detail(uuid)
to authenticated, service_role;
