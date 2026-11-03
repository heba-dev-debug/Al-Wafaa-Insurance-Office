-- 1.7 Money: receivables, payments, how each payment is split over receivables, reversals,
-- and the end-of-day cashbox closings. Decisions: D-14 (currency), D-15 (money rules),
-- D-39 (cashbox). Read with docs/DATABASE.md, "المالية".
--
-- The rules, all enforced here so no screen, script or import can skip them:
--   * Amounts are numeric(14,2), every amount carries its currency, and nothing stores what
--     is "left": receivable_balances and customer_balances compute it.
--   * Payments, their splits and reversals never change and are never deleted, not by the
--     manager and not by the secret key. A wrong payment is reversed, with a reason.
--   * Staff write money only through record_payment() and reverse_payment(), each one
--     transaction. Receivables are added directly (with the finance permission).
--   * Deferred checks at commit: a payment is split exactly (or keeps the rest as the
--     customer's credit, when asked), never onto another customer's receivable, never in
--     another currency, and never pays a receivable past its amount.
--
-- Errors meant for the screen are raised with the action's error code as the message
-- (lib/actions/types.ts: invalid_input, forbidden, not_found, overpayment, currency_mismatch,
-- future_date, already_reversed), and the details in English for the logs.
--
-- Not here yet: paper references and receipt numbers (1.8, D-29), the customer statement
-- (5.8), closing the cashbox (5.5), and the link to policies (policies arrive in 1.5).

-- ---------------------------------------------------------------------------
-- Numbers people see: R-00001, P-00001
-- ---------------------------------------------------------------------------

create sequence public.receivable_number_seq;
create sequence public.payment_number_seq;

create function public.next_receivable_number()
returns text
language sql volatile security definer
set search_path = ''
as $$
  select 'R-' || lpad(n::text, greatest(5, length(n::text)), '0')
  from (select nextval('public.receivable_number_seq') as n) s
$$;

create function public.next_payment_number()
returns text
language sql volatile security definer
set search_path = ''
as $$
  select 'P-' || lpad(n::text, greatest(5, length(n::text)), '0')
  from (select nextval('public.payment_number_seq') as n) s
$$;

-- ---------------------------------------------------------------------------
-- Receivables: what a customer owes
-- ---------------------------------------------------------------------------

create table public.receivables (
  id uuid primary key default gen_random_uuid(),
  number text not null default public.next_receivable_number(),
  customer_id uuid not null references public.customers (id),
  -- The policy it's for, when there is one. The foreign key is added with policies (1.5).
  policy_id uuid,
  description text not null check (length(btrim(description)) between 2 and 300),
  amount numeric(14, 2) not null check (amount > 0),
  currency char(3) not null default 'ILS' check (currency in ('ILS', 'JOD', 'USD')),
  due_on date not null,
  responsible_staff_id uuid references public.staff (id),
  notes text check (notes is null or length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

create unique index receivables_number_key on public.receivables (number);
create index receivables_customer_idx on public.receivables (customer_id) where archived_at is null;
create index receivables_due_idx on public.receivables (due_on) where archived_at is null;
create index receivables_policy_idx on public.receivables (policy_id) where policy_id is not null;

select public.setup_data_table('public.receivables');

-- ---------------------------------------------------------------------------
-- Payments: money received. Never changed, never deleted (D-15).
-- ---------------------------------------------------------------------------

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  number text not null default public.next_payment_number(),
  customer_id uuid not null references public.customers (id),
  amount numeric(14, 2) not null check (amount > 0),
  currency char(3) not null check (currency in ('ILS', 'JOD', 'USD')),
  method text not null check (method in ('cash', 'transfer', 'cheque', 'card')),
  -- Cheque number and bank, transfer reference, and so on.
  method_details jsonb not null default '{}' check (jsonb_typeof(method_details) = 'object'),
  paid_at timestamptz not null default now(),
  received_by uuid not null references public.staff (id),
  -- Who handed over the money: the customer, or someone else (R-7).
  payer_kind text not null default 'customer' check (payer_kind in ('customer', 'other')),
  payer_name text check (payer_name is null or length(btrim(payer_name)) between 2 and 150),
  payer_relation text check (payer_relation is null or length(payer_relation) <= 60),
  payer_phone text check (payer_phone is null or public.is_e164(payer_phone)),
  -- What isn't split over receivables stays as the customer's credit. Only when asked.
  is_credit boolean not null default false,
  -- The reversed payment this one corrects (reverse_payment with a replacement).
  replaces_payment_id uuid references public.payments (id),
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint payments_other_payer_named check (payer_kind = 'customer' or payer_name is not null),
  constraint payments_customer_payer_unnamed check (
    payer_kind = 'other' or (payer_name is null and payer_relation is null and payer_phone is null)
  )
);

create unique index payments_number_key on public.payments (number);
create index payments_customer_idx on public.payments (customer_id);
create index payments_paid_at_idx on public.payments (paid_at);
create index payments_received_by_idx on public.payments (received_by, paid_at);
create unique index payments_replaces_key on public.payments (replaces_payment_id) where replaces_payment_id is not null;

select public.setup_data_table('public.payments');

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id),
  receivable_id uuid not null references public.receivables (id),
  amount numeric(14, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint payment_allocations_once unique (payment_id, receivable_id)
);

create index payment_allocations_receivable_idx on public.payment_allocations (receivable_id);

select public.setup_data_table('public.payment_allocations');

-- The correction (D-15 rule 4): the payment stays, and this says it no longer counts.
-- Who reversed it and when are created_by and created_at.
create table public.payment_reversals (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint payment_reversals_once unique (payment_id)
);

select public.setup_data_table('public.payment_reversals');

-- End of day for each staff member (D-39). Written by close_cashbox() in 5.5, never changed.
create table public.cash_closings (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  date date not null,
  -- {"cash": {"ILS": "1250.00"}, "cheque": {...}}: by method, then currency, amounts as text.
  expected jsonb not null check (jsonb_typeof(expected) = 'object'),
  counted jsonb not null check (jsonb_typeof(counted) = 'object'),
  difference jsonb not null check (jsonb_typeof(difference) = 'object'),
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint cash_closings_once_a_day unique (staff_id, date)
);

select public.setup_data_table('public.cash_closings');

-- Never changed, for everyone (forbid_change is the audit log's own guard, 1.10).
create trigger never_changes before update on public.payments
  for each row execute function public.forbid_change();
create trigger never_changes before update on public.payment_allocations
  for each row execute function public.forbid_change();
create trigger never_changes before update on public.payment_reversals
  for each row execute function public.forbid_change();
create trigger never_changes before update on public.cash_closings
  for each row execute function public.forbid_change();

-- ---------------------------------------------------------------------------
-- Checks at commit
-- ---------------------------------------------------------------------------

-- A payment is split exactly: the splits add up to its amount, or to less when the rest is
-- the customer's credit.
create function public.check_payment_total(p_payment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  split numeric(14, 2);
begin
  select * into p from public.payments where id = p_payment;
  select coalesce(sum(a.amount), 0) into split from public.payment_allocations a where a.payment_id = p_payment;
  if split > p.amount or (split < p.amount and not p.is_credit) then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('payment %s is %s but its splits add up to %s', p.number, p.amount, split);
  end if;
end;
$$;

create function public.check_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_payment_total(new.id);
  return null;
end;
$$;

-- Each split: the same customer, the same currency, a receivable that's still there, and
-- never more paid on it than it's for. The receivable is locked, so two payments at once
-- can't both take the last shekel.
create function public.check_allocation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.receivables;
  p public.payments;
  paid numeric(14, 2);
begin
  select * into r from public.receivables where id = new.receivable_id for update;
  select * into p from public.payments where id = new.payment_id;
  if r.archived_at is not null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('receivable %s is archived', r.number);
  end if;
  if r.customer_id <> p.customer_id then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('payment %s and receivable %s belong to different customers', p.number, r.number);
  end if;
  if r.currency <> p.currency then
    raise exception 'currency_mismatch'
      using errcode = 'P0001', detail = format('payment %s is in %s, receivable %s in %s', p.number, p.currency, r.number, r.currency);
  end if;
  select coalesce(sum(a.amount), 0) into paid
  from public.payment_allocations a
  where a.receivable_id = r.id
    and not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id);
  if paid > r.amount then
    raise exception 'overpayment'
      using errcode = 'P0001', detail = format('receivable %s is %s, payments on it add up to %s', r.number, r.amount, paid);
  end if;
  perform public.check_payment_total(new.payment_id);
  return null;
end;
$$;

create constraint trigger check_payment after insert on public.payments
  deferrable initially deferred for each row execute function public.check_payment();
create constraint trigger check_allocation after insert on public.payment_allocations
  deferrable initially deferred for each row execute function public.check_allocation();

-- A receivable's amount, currency, customer and number never change: archive it and add a
-- new one. And it can't be archived while payments on it still count.
create function public.guard_receivable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.amount <> old.amount or new.currency <> old.currency
     or new.customer_id <> old.customer_id or new.number <> old.number then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('receivable %s: amount, currency, customer and number never change', old.number);
  end if;
  if old.archived_at is null and new.archived_at is not null and exists (
    select 1 from public.payment_allocations a
    where a.receivable_id = old.id
      and not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id)
  ) then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('receivable %s has payments: reverse them first', old.number);
  end if;
  return new;
end;
$$;

create trigger guard_receivable before update on public.receivables
  for each row execute function public.guard_receivable();

-- ---------------------------------------------------------------------------
-- Balances, always computed (D-15 rule 2)
-- ---------------------------------------------------------------------------

-- Each receivable: paid = splits from payments that weren't reversed.
create view public.receivable_balances with (security_invoker = true) as
select
  r.id, r.number, r.customer_id, r.policy_id, r.description, r.amount, r.currency, r.due_on,
  r.responsible_staff_id, r.created_at, r.archived_at,
  b.paid,
  (r.amount - b.paid)::numeric(14, 2) as remaining,
  case
    when r.amount = b.paid then 'paid'
    when r.due_on < public.today_hebron() then 'overdue'
    when b.paid = 0 then 'unpaid'
    else 'partial'
  end as status,
  case when r.amount > b.paid and r.due_on < public.today_hebron() then public.today_hebron() - r.due_on end as overdue_days
from public.receivables r
cross join lateral (
  select coalesce(sum(a.amount), 0)::numeric(14, 2) as paid
  from public.payment_allocations a
  where a.receivable_id = r.id
    and not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id)
) b;

-- Each customer and currency: owed, paid, left, and credit (paid beyond what was owed).
create view public.customer_balances with (security_invoker = true) as
with owed as (
  select customer_id, currency, sum(amount) as due, sum(paid) as paid
  from public.receivable_balances
  where archived_at is null
  group by customer_id, currency
), credit as (
  select p.customer_id, p.currency,
    sum(p.amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.payment_id = p.id), 0)) as credit
  from public.payments p
  where p.is_credit and not exists (select 1 from public.payment_reversals v where v.payment_id = p.id)
  group by p.customer_id, p.currency
)
select
  customer_id, currency,
  coalesce(o.due, 0)::numeric(14, 2) as due,
  coalesce(o.paid, 0)::numeric(14, 2) as paid,
  (coalesce(o.due, 0) - coalesce(o.paid, 0))::numeric(14, 2) as remaining,
  coalesce(c.credit, 0)::numeric(14, 2) as credit
from owed o
full join credit c using (customer_id, currency);

-- What a receivable has left, optionally treating one payment as already reversed (a correction
-- in progress). Inside the money functions only; screens read receivable_balances.
create function public.receivable_left(p_receivable uuid, p_ignore_payment uuid default null)
returns numeric
language sql stable security definer
set search_path = ''
as $$
  select rv.amount - coalesce((
    select sum(a.amount) from public.payment_allocations a
    where a.receivable_id = rv.id
      and a.payment_id is distinct from p_ignore_payment
      and not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id)
  ), 0)
  from public.receivables rv
  where rv.id = p_receivable
$$;

-- ---------------------------------------------------------------------------
-- record_payment(): the only way staff record money (D-15)
-- ---------------------------------------------------------------------------

-- Checks every rule, splits the payment (oldest due first, unless p_allocations says how),
-- saves it with its splits in one transaction, and returns the summary. With p_preview it
-- returns the same summary and saves nothing: the "summary before saving" screen (5.2).
-- With p_replaces it first reverses that payment (finance_correct), for a correction that
-- comes with the right payment in the same step.
--
-- p_allocations: [{"receivable_id": "…", "amount": "700.00"}]. Amounts as text or numbers.
-- p_payer: {"kind": "other", "name": "…", "relation": "أخوه", "phone": "+970…"}; null = the customer.
-- Returns amounts as text ("500.00"), never as JSON numbers (D-15):
--   {"payment_id", "number", "currency", "amount", "credit", "remaining_before", "remaining_after",
--    "allocations": [{"receivable_id", "number", "amount", "remaining_before", "remaining_after"}]}
create function public.record_payment(
  p_customer uuid,
  p_amount numeric,
  p_currency text,
  p_method text,
  p_allocations jsonb default null,
  p_method_details jsonb default '{}',
  p_paid_at timestamptz default null,
  p_payer jsonb default null,
  p_as_credit boolean default false,
  p_note text default null,
  p_preview boolean default false,
  p_replaces uuid default null,
  p_replace_reason text default null,
  p_received_by uuid default null
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  -- The server with the secret key (the import, 8.6): no staff row, and it names who received.
  is_server boolean := public.current_staff_id() is null and coalesce(auth.jwt() ->> 'role', '') = 'service_role';
  receiver uuid;
  amt numeric(14, 2);
  when_paid timestamptz := coalesce(p_paid_at, now());
  who_paid text := coalesce(p_payer ->> 'kind', 'customer');
  plan jsonb := '[]';
  left_over numeric(14, 2);
  split numeric(14, 2);
  before_total numeric(14, 2);
  allocated numeric(14, 2) := 0;
  given_back numeric(14, 2) := 0;
  r record;
  item jsonb;
  pid uuid;
  pnum text;
begin
  -- Who may.
  if not (is_server or public.has_permission('finance')) then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the finance permission';
  end if;
  if p_replaces is not null and not (is_server or public.has_permission('finance_correct')) then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'replacing a payment needs finance_correct';
  end if;
  -- Staff receive the money themselves; only the server names someone.
  receiver := coalesce(me, case when is_server then p_received_by end);
  if receiver is null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'nobody received this payment';
  end if;

  -- The amount, currency, method and date.
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount >= 1e12 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the amount must be above zero, with at most two decimals';
  end if;
  amt := p_amount;
  if p_currency is null or p_currency not in ('ILS', 'JOD', 'USD') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown currency %s', p_currency);
  end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'cheque', 'card') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown method %s', p_method);
  end if;
  -- A few minutes of slack for a computer clock that runs fast.
  if when_paid > now() + interval '5 minutes' then
    raise exception 'future_date' using errcode = 'P0001', detail = 'a payment can''t be dated in the future';
  end if;
  if who_paid not in ('customer', 'other') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'payer kind is customer or other';
  end if;
  if who_paid = 'other' and length(btrim(coalesce(p_payer ->> 'name', ''))) < 2 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a payment from someone else needs their name';
  end if;
  if not exists (select 1 from public.customers c where c.id = p_customer and c.archived_at is null) then
    raise exception 'not_found' using errcode = 'P0001', detail = 'customer not found';
  end if;

  -- The payment being replaced: it must exist and still count.
  if p_replaces is not null then
    perform 1 from public.payments where id = p_replaces for update;
    if not found then
      raise exception 'not_found' using errcode = 'P0001', detail = 'the payment to replace was not found';
    end if;
    if exists (select 1 from public.payment_reversals v where v.payment_id = p_replaces) then
      raise exception 'already_reversed' using errcode = 'P0001', detail = 'that payment was already reversed';
    end if;
    if length(btrim(coalesce(p_replace_reason, ''))) < 3 then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'a correction needs its reason';
    end if;
    select coalesce(sum(a.amount), 0) into given_back
    from public.payment_allocations a
    join public.receivables rv on rv.id = a.receivable_id
    where a.payment_id = p_replaces and rv.customer_id = p_customer and rv.currency = p_currency;
  end if;

  -- One payment at a time per customer and currency, so the remaining we read stays true.
  if not p_preview then
    perform 1 from public.receivables
    where customer_id = p_customer and currency = p_currency and archived_at is null
    for update;
  end if;

  select coalesce(sum(b.remaining), 0) into before_total
  from public.receivable_balances b
  where b.customer_id = p_customer and b.currency = p_currency and b.archived_at is null;

  if p_allocations is null then
    -- Oldest due first.
    left_over := amt;
    for r in
      select rv.id, rv.number, public.receivable_left(rv.id, p_replaces) as remaining
      from public.receivables rv
      where rv.customer_id = p_customer and rv.currency = p_currency and rv.archived_at is null
      order by rv.due_on, rv.created_at, rv.number
    loop
      exit when left_over = 0;
      continue when r.remaining <= 0;
      split := least(r.remaining, left_over);
      plan := plan || jsonb_build_object('receivable_id', r.id, 'number', r.number, 'amount', split::text,
        'remaining_before', r.remaining::text, 'remaining_after', (r.remaining - split)::text);
      left_over := left_over - split;
    end loop;
    if left_over > 0 and not p_as_credit then
      raise exception 'overpayment'
        using errcode = 'P0001', detail = format('%s is more than the %s left', amt, amt - left_over);
    end if;
  else
    if jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'allocations must be a non-empty list';
    end if;
    for item in select * from jsonb_array_elements(p_allocations) loop
      begin
        split := (item ->> 'amount')::numeric;
      exception when others then
        split := null;
      end;
      if split is null or split <= 0 or split <> round(split, 2) then
        raise exception 'invalid_input' using errcode = 'P0001', detail = 'every split needs an amount above zero';
      end if;
      select rv.id, rv.number, rv.currency, public.receivable_left(rv.id, p_replaces) as remaining into r
      from public.receivables rv
      where rv.id::text = item ->> 'receivable_id' and rv.customer_id = p_customer and rv.archived_at is null;
      if not found then
        raise exception 'not_found' using errcode = 'P0001', detail = format('receivable %s not found for this customer', item ->> 'receivable_id');
      end if;
      if r.currency <> p_currency then
        raise exception 'currency_mismatch'
          using errcode = 'P0001', detail = format('receivable %s is in %s, the payment in %s', r.number, r.currency, p_currency);
      end if;
      if exists (select 1 from jsonb_array_elements(plan) e where e ->> 'receivable_id' = r.id::text) then
        raise exception 'invalid_input' using errcode = 'P0001', detail = format('receivable %s is listed twice', r.number);
      end if;
      if split > r.remaining then
        raise exception 'overpayment'
          using errcode = 'P0001', detail = format('receivable %s has %s left, not %s', r.number, r.remaining, split);
      end if;
      plan := plan || jsonb_build_object('receivable_id', r.id, 'number', r.number, 'amount', split::text,
        'remaining_before', r.remaining::text, 'remaining_after', (r.remaining - split)::text);
    end loop;
  end if;

  select coalesce(sum((e ->> 'amount')::numeric), 0) into allocated from jsonb_array_elements(plan) e;
  if allocated > amt then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('the splits add up to %s, more than %s', allocated, amt);
  end if;
  if allocated < amt and not p_as_credit then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('the splits add up to %s, not %s (or keep the rest as credit)', allocated, amt);
  end if;

  if not p_preview then
    if p_replaces is not null then
      perform set_config('app.reason', btrim(p_replace_reason), true);
      insert into public.payment_reversals (payment_id, reason) values (p_replaces, btrim(p_replace_reason));
    end if;
    perform set_config('app.reason', '', true);

    insert into public.payments (
      customer_id, amount, currency, method, method_details, paid_at, received_by,
      payer_kind, payer_name, payer_relation, payer_phone, is_credit, replaces_payment_id, note
    ) values (
      p_customer, amt, p_currency, p_method, coalesce(p_method_details, '{}'), when_paid, receiver,
      who_paid,
      case when who_paid = 'other' then btrim(p_payer ->> 'name') end,
      case when who_paid = 'other' then nullif(btrim(p_payer ->> 'relation'), '') end,
      case when who_paid = 'other' then nullif(btrim(p_payer ->> 'phone'), '') end,
      allocated < amt, p_replaces, nullif(btrim(p_note), '')
    )
    returning id, number into pid, pnum;

    insert into public.payment_allocations (payment_id, receivable_id, amount)
    select pid, (e ->> 'receivable_id')::uuid, (e ->> 'amount')::numeric
    from jsonb_array_elements(plan) e;
  end if;

  return jsonb_build_object(
    'payment_id', pid,
    'number', pnum,
    'currency', p_currency,
    'amount', amt::text,
    'credit', (amt - allocated)::text,
    'remaining_before', before_total::text,
    'remaining_after', (before_total + given_back - allocated)::text,
    'allocations', plan
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- reverse_payment(): the correction (D-15 rule 4)
-- ---------------------------------------------------------------------------

-- The payment stays; a reversal with the reason and who did it says it no longer counts.
-- For a correction with the right payment, use record_payment(… p_replaces) instead.
create function public.reverse_payment(p_payment uuid, p_reason text)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  rid uuid;
begin
  if not public.has_permission('finance_correct') then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the finance_correct permission';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a correction needs its reason';
  end if;
  -- Locked, so two people correcting the same payment at once get already_reversed, not an error.
  perform 1 from public.payments where id = p_payment for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001', detail = 'payment not found';
  end if;
  if exists (select 1 from public.payment_reversals v where v.payment_id = p_payment) then
    raise exception 'already_reversed' using errcode = 'P0001', detail = 'that payment was already reversed';
  end if;
  perform set_config('app.reason', btrim(p_reason), true);
  insert into public.payment_reversals (payment_id, reason) values (p_payment, btrim(p_reason))
  returning id into rid;
  perform set_config('app.reason', '', true);
  return rid;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS: finance reads; finance adds receivables; money moves only through the functions.
-- followup sees none of it (DATABASE.md, "الصلاحيات").
-- ---------------------------------------------------------------------------

create policy receivables_select on public.receivables for select to authenticated
  using ((select public.has_permission('finance')));
create policy receivables_insert on public.receivables for insert to authenticated
  with check ((select public.has_permission('finance')));
create policy receivables_update on public.receivables for update to authenticated
  using ((select public.has_permission('finance'))) with check ((select public.has_permission('finance')));

create policy payments_select on public.payments for select to authenticated
  using ((select public.has_permission('finance')));
create policy payment_allocations_select on public.payment_allocations for select to authenticated
  using ((select public.has_permission('finance')));
create policy payment_reversals_select on public.payment_reversals for select to authenticated
  using ((select public.has_permission('finance')));

-- Each staff member sees their own closings; the manager sees all of them.
create policy cash_closings_select on public.cash_closings for select to authenticated
  using (
    (select public.has_permission('finance'))
    and (staff_id = (select public.current_staff_id()) or (select public.staff_role()) = 'owner')
  );

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.receivables, public.payments, public.payment_allocations, public.payment_reversals,
  public.cash_closings, public.receivable_balances, public.customer_balances
  from anon, authenticated, service_role;
revoke all on sequence public.receivable_number_seq, public.payment_number_seq from anon, authenticated;

grant select on public.receivables, public.payments, public.payment_allocations, public.payment_reversals,
  public.cash_closings, public.receivable_balances, public.customer_balances
  to authenticated, service_role;

-- number is set by the database; amount, currency and customer never change after.
grant insert (customer_id, policy_id, description, amount, currency, due_on, responsible_staff_id, notes)
  on public.receivables to authenticated;
grant update (policy_id, description, due_on, responsible_staff_id, notes, archived_at, archive_reason)
  on public.receivables to authenticated;

-- The server with the secret key (the import, 8.6) writes like staff do, through the functions,
-- plus receivables directly. Nobody inserts payments or reversals by hand.
grant insert, update on public.receivables to service_role;
grant usage on sequence public.receivable_number_seq to service_role;

revoke execute on function
  public.next_receivable_number(),
  public.next_payment_number(),
  public.check_payment_total(uuid),
  public.check_payment(),
  public.check_allocation(),
  public.guard_receivable(),
  public.receivable_left(uuid, uuid),
  public.record_payment(uuid, numeric, text, text, jsonb, jsonb, timestamptz, jsonb, boolean, text, boolean, uuid, text, uuid),
  public.reverse_payment(uuid, text)
from public, anon, authenticated, service_role;

grant execute on function public.next_receivable_number() to authenticated, service_role;
grant execute on function
  public.record_payment(uuid, numeric, text, text, jsonb, jsonb, timestamptz, jsonb, boolean, text, boolean, uuid, text, uuid),
  public.reverse_payment(uuid, text)
to authenticated, service_role;
