-- 1.8 The paper side: ledgers, paper references tying a ledger page or receipt to any record,
-- and uploaded files in a private bucket. Decisions: D-16 (archive), D-29 (paper references),
-- D-30 (files). Read with docs/DATABASE.md, "الأرشيف والملفات".
--
-- A receipt number is used once per ledger: anywhere it's written, a second use is
-- duplicate_receipt (lib/actions/types.ts). record_payment() now takes the receipt, so the
-- payment and its paper reference are saved together or not at all (D-15 rule 5).
--
-- Files: the bucket is private and has no storage policies for staff at all. The server
-- checks the permission (documents' RLS below), then uploads and makes the 5-minute link
-- with the secret key (5.7). policy_id and the license ids get their foreign keys when those
-- tables arrive (1.5, 1.6).

-- ---------------------------------------------------------------------------
-- Ledgers
-- ---------------------------------------------------------------------------

create table public.ledgers (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('receipts', 'policies', 'other')),
  -- The number written on the cover («دفتر 7»).
  number integer not null check (number > 0),
  label text check (label is null or length(label) <= 100),
  started_on date,
  ended_on date,
  notes text check (notes is null or length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint ledgers_dates check (ended_on is null or started_on is null or ended_on >= started_on)
);

create unique index ledgers_number_key on public.ledgers (kind, number) where archived_at is null;

select public.setup_data_table('public.ledgers');

-- ---------------------------------------------------------------------------
-- Paper references (D-29)
-- ---------------------------------------------------------------------------

-- Receipt numbers in one form: Arabic digits to 0-9, no spaces around.
create function public.tidy_receipt_no(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select nullif(btrim(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '')
$$;

create table public.paper_refs (
  id uuid primary key default gen_random_uuid(),
  ledger_id uuid not null references public.ledgers (id),
  page integer not null check (page between 1 and 10000),
  line integer check (line is null or line between 1 and 1000),
  receipt_no text check (receipt_no is null or length(receipt_no) between 1 and 30),
  entry_date date,
  -- What it's about: exactly one of these.
  customer_id uuid references public.customers (id),
  policy_id uuid,
  vehicle_license_id uuid,
  personal_license_id uuid,
  receivable_id uuid references public.receivables (id),
  payment_id uuid references public.payments (id),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint paper_refs_one_record check (
    num_nonnulls(customer_id, policy_id, vehicle_license_id, personal_license_id, receivable_id, payment_id) = 1
  )
);

-- The safety net under check_receipt_free() below.
create unique index paper_refs_receipt_key on public.paper_refs (ledger_id, receipt_no)
  where receipt_no is not null and archived_at is null;
create index paper_refs_page_idx on public.paper_refs (ledger_id, page);
create index paper_refs_receipt_idx on public.paper_refs (receipt_no) where receipt_no is not null;
create index paper_refs_customer_idx on public.paper_refs (customer_id) where customer_id is not null;
create index paper_refs_policy_idx on public.paper_refs (policy_id) where policy_id is not null;
create index paper_refs_receivable_idx on public.paper_refs (receivable_id) where receivable_id is not null;
create index paper_refs_payment_idx on public.paper_refs (payment_id) where payment_id is not null;

-- Is this receipt number still free in this ledger? Raises duplicate_receipt if not, and
-- invalid_input for a ledger that's missing or archived. The ledger is locked so two people
-- writing the same receipt at once can't both pass.
create function public.check_receipt_free(p_ledger uuid, p_receipt text, p_except uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.ledgers l where l.id = p_ledger and l.archived_at is null for update;
  if not found then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'ledger not found or archived';
  end if;
  if p_receipt is not null and exists (
    select 1 from public.paper_refs r
    where r.ledger_id = p_ledger and r.receipt_no = p_receipt and r.archived_at is null
      and r.id is distinct from p_except
  ) then
    raise exception 'duplicate_receipt'
      using errcode = 'P0001', detail = format('receipt %s is already in this ledger', p_receipt);
  end if;
end;
$$;

create function public.guard_paper_ref()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.receipt_no := public.tidy_receipt_no(new.receipt_no);
  if new.archived_at is null and (
    tg_op = 'INSERT' or new.ledger_id <> old.ledger_id or new.receipt_no is distinct from old.receipt_no
    or old.archived_at is not null
  ) then
    perform public.check_receipt_free(new.ledger_id, new.receipt_no, new.id);
  end if;
  return new;
end;
$$;

create trigger guard_paper_ref before insert or update on public.paper_refs
  for each row execute function public.guard_paper_ref();

select public.setup_data_table('public.paper_refs');

-- ---------------------------------------------------------------------------
-- Documents: uploaded files (D-30)
-- ---------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  -- Inside the private bucket «documents». Set by the server when it uploads.
  storage_path text not null check (length(storage_path) between 3 and 300),
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime text not null check (mime in ('image/webp', 'image/jpeg', 'image/png', 'application/pdf')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  -- What it belongs to: exactly one of these (a ledger page's photo hangs on its paper reference).
  customer_id uuid references public.customers (id),
  policy_id uuid,
  vehicle_license_id uuid,
  personal_license_id uuid,
  receivable_id uuid references public.receivables (id),
  payment_id uuid references public.payments (id),
  paper_ref_id uuid references public.paper_refs (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint documents_one_record check (
    num_nonnulls(customer_id, policy_id, vehicle_license_id, personal_license_id, receivable_id, payment_id, paper_ref_id) = 1
  )
);

create unique index documents_path_key on public.documents (storage_path);
create index documents_customer_idx on public.documents (customer_id) where customer_id is not null;
create index documents_policy_idx on public.documents (policy_id) where policy_id is not null;
create index documents_payment_idx on public.documents (payment_id) where payment_id is not null;
create index documents_paper_ref_idx on public.documents (paper_ref_id) where paper_ref_id is not null;
-- For the 90-day purge of archived files (D-30).
create index documents_archived_idx on public.documents (archived_at) where archived_at is not null;

select public.setup_data_table('public.documents');

-- The permission a record's papers and files go with: what you may see, you may see its papers.
create function public.may_see_linked(
  p_customer uuid, p_policy uuid, p_vehicle_license uuid, p_personal_license uuid,
  p_receivable uuid, p_payment uuid, p_paper_ref uuid
)
returns boolean
language sql stable
set search_path = ''
as $$
  select case
    when p_customer is not null then public.has_permission('customers')
    when p_policy is not null then public.has_permission('policies')
    when p_vehicle_license is not null or p_personal_license is not null then public.has_permission('licenses')
    when p_receivable is not null or p_payment is not null then public.has_permission('finance')
    when p_paper_ref is not null then public.has_permission('archive') or public.has_permission('followup')
    else false
  end
$$;

-- The private bucket. Only on Supabase (the test database has no storage schema).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('documents', 'documents', false, 10485760, array['image/webp', 'image/jpeg', 'image/png', 'application/pdf'])
    on conflict (id) do update set public = false;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- record_payment() takes the paper receipt
-- ---------------------------------------------------------------------------

drop function public.record_payment(uuid, numeric, text, text, jsonb, jsonb, timestamptz, jsonb, boolean, text, boolean, uuid, text, uuid);

-- Same as 1.7, plus p_paper_ref: {"ledger_id": "…", "page": 32, "line": 4, "receipt_no": "4419"},
-- saved with the payment. A used receipt number is duplicate_receipt before anything is saved,
-- in the preview too.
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
  p_received_by uuid default null,
  p_paper_ref jsonb default null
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
  ref_id uuid;
  ref_ledger uuid;
  ref_page integer;
  ref_line integer;
  ref_receipt text;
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

  -- The paper receipt (D-29): ledger, page, line and receipt number, checked in the preview too.
  if p_paper_ref is not null then
    begin
      ref_ledger := (p_paper_ref ->> 'ledger_id')::uuid;
      ref_page := (p_paper_ref ->> 'page')::integer;
      ref_line := (p_paper_ref ->> 'line')::integer;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the paper reference needs a ledger, a page and maybe a line';
    end;
    ref_receipt := public.tidy_receipt_no(p_paper_ref ->> 'receipt_no');
    if ref_ledger is null or ref_page is null then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the paper reference needs a ledger and a page';
    end if;
    perform public.check_receipt_free(ref_ledger, ref_receipt, null);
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

    if p_paper_ref is not null then
      insert into public.paper_refs (ledger_id, page, line, receipt_no, entry_date, payment_id)
      values (ref_ledger, ref_page, ref_line, ref_receipt, (when_paid at time zone 'Asia/Hebron')::date, pid)
      returning id into ref_id;
    end if;
  end if;

  return jsonb_build_object(
    'payment_id', pid,
    'paper_ref_id', ref_id,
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
-- RLS
-- ---------------------------------------------------------------------------

-- Ledgers and paper references: archive reads and adds; followup reads them too (DATABASE.md).
create policy ledgers_select on public.ledgers for select to authenticated
  using ((select public.has_permission('archive')) or (select public.has_permission('followup')));
create policy ledgers_insert on public.ledgers for insert to authenticated
  with check ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup');
create policy ledgers_update on public.ledgers for update to authenticated
  using ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup');

create policy paper_refs_select on public.paper_refs for select to authenticated
  using ((select public.has_permission('archive')) or (select public.has_permission('followup')));
create policy paper_refs_insert on public.paper_refs for insert to authenticated
  with check (
    (select public.has_permission('archive')) and (select public.staff_role()) <> 'followup'
    and public.may_see_linked(customer_id, policy_id, vehicle_license_id, personal_license_id, receivable_id, payment_id, null)
  );
create policy paper_refs_update on public.paper_refs for update to authenticated
  using ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup');

-- Files: whoever may see the record may see its files. The server adds them after the upload
-- (5.7), so staff have no insert here; archiving needs archive.
create policy documents_select on public.documents for select to authenticated
  using (public.may_see_linked(customer_id, policy_id, vehicle_license_id, personal_license_id, receivable_id, payment_id, paper_ref_id));
create policy documents_update on public.documents for update to authenticated
  using ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('archive')) and (select public.staff_role()) <> 'followup');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.ledgers, public.paper_refs, public.documents from anon, authenticated;

grant select on public.ledgers, public.paper_refs, public.documents to authenticated;
grant insert (kind, number, label, started_on, ended_on, notes) on public.ledgers to authenticated;
grant update (kind, number, label, started_on, ended_on, notes, archived_at, archive_reason) on public.ledgers to authenticated;
grant insert (ledger_id, page, line, receipt_no, entry_date, customer_id, policy_id, vehicle_license_id,
              personal_license_id, receivable_id, payment_id, note)
  on public.paper_refs to authenticated;
-- What a reference points at doesn't move; a wrong one is archived and written again.
grant update (ledger_id, page, line, receipt_no, entry_date, note, archived_at, archive_reason)
  on public.paper_refs to authenticated;
-- Files are added by the server after the upload (5.7); staff only archive them.
grant update (file_name, archived_at, archive_reason) on public.documents to authenticated;

grant select, insert, update on public.ledgers, public.paper_refs, public.documents to service_role;

revoke execute on function
  public.check_receipt_free(uuid, text, uuid),
  public.guard_paper_ref(),
  public.record_payment(uuid, numeric, text, text, jsonb, jsonb, timestamptz, jsonb, boolean, text, boolean, uuid, text, uuid, jsonb)
from public, anon, authenticated, service_role;
revoke execute on function
  public.tidy_receipt_no(text),
  public.may_see_linked(uuid, uuid, uuid, uuid, uuid, uuid, uuid)
from public, anon;

grant execute on function public.tidy_receipt_no(text), public.may_see_linked(uuid, uuid, uuid, uuid, uuid, uuid, uuid)
  to authenticated, service_role;
grant execute on function
  public.record_payment(uuid, numeric, text, text, jsonb, jsonb, timestamptz, jsonb, boolean, text, boolean, uuid, text, uuid, jsonb)
to authenticated, service_role;
