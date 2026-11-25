-- The Excel and the site are the same book (25/11/2026).
--
-- The office keeps every debt and payment in both: written in the Excel, and entered on the site
-- («إضافة دين», «تسجيل دفعة»). Until now an Excel update compared the file only with what earlier
-- files had brought in, so a debt entered on the site and also written in the Excel was counted
-- twice (the file's increase became a second debt), and a payment entered on both was taken twice.
-- Now the file's amount is compared with what the customer owes on the site altogether: every
-- open debt (from Excel, by hand, from a policy) less any credit. The same amount → nothing moves;
-- only a real difference becomes a debt or a payment, and a payment goes to their oldest debts
-- of any kind. Nothing already in the database changes, and notes are never touched.

create or replace function public.import_ledger_remaining(p_customer uuid, p_currency text)
returns numeric
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select cb.remaining - cb.credit from public.customer_balances cb
    where cb.customer_id = p_customer and cb.currency = p_currency
  ), 0)::numeric(14, 2)
$$;

create or replace function public.import_commit_update(p_row uuid, p_customer uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  r public.import_rows;
  j public.import_jobs;
  p jsonb;
  ph text;
  v_notes text;
  line text;
  old_notes text;
  added text[] := '{}';
  cur text;
  due numeric(14, 2);
  left_now numeric(14, 2);
  delta numeric(14, 2);
  rec uuid;
  pay uuid;
  to_pay numeric(14, 2);
  part numeric(14, 2);
  o record;
begin
  select * into r from public.import_rows where id = p_row;
  select * into j from public.import_jobs where id = r.job_id;
  p := r.parsed;
  if not exists (select 1 from public.customers c where c.id = p_customer and c.archived_at is null) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the customer to update is gone';
  end if;

  foreach ph in array array(select jsonb_array_elements_text(coalesce(p -> 'phones', '[]'))) loop
    if not exists (select 1 from public.customer_phones cp where cp.customer_id = p_customer and cp.phone = ph and cp.archived_at is null) then
      insert into public.customer_phones (customer_id, phone, is_primary)
      values (p_customer, ph, not exists (select 1 from public.customer_phones cp where cp.customer_id = p_customer and cp.is_primary and cp.archived_at is null));
    end if;
  end loop;

  -- Note lines the customer doesn't have yet; what staff wrote stays.
  v_notes := public.import_notes(r.raw, r.fixes, j.mapping);
  select coalesce(notes, '') into old_notes from public.customers where id = p_customer;
  if v_notes is not null then
    foreach line in array regexp_split_to_array(v_notes, E'\n') loop
      if btrim(line) <> '' and position(btrim(line) in old_notes) = 0 then
        added := added || btrim(line);
      end if;
    end loop;
    if cardinality(added) > 0 then
      update public.customers
         set notes = left(concat_ws(E'\n', nullif(old_notes, ''), array_to_string(added, E'\n')), 2000)
       where id = p_customer;
    end if;
  end if;

  cur := coalesce(p ->> 'currency', 'ILS');
  due := coalesce((p ->> 'due')::numeric, 0);
  left_now := public.import_ledger_remaining(p_customer, cur);
  delta := due - left_now;

  if delta > 0 then
    insert into public.receivables (customer_id, description, amount, currency, due_on, responsible_staff_id, notes, import_row_id)
    values (p_customer, 'زيادة حسب كشف Excel', delta, cur, j.balance_date, me,
      format('من تحديث Excel: %s، الصف %s (كان %s وصار %s)', j.file_name, r.row_no, left_now, due), r.id)
    returning id into rec;
  elsif delta < 0 then
    if r.resolution is distinct from 'pay' then
      raise exception 'invalid_input' using errcode = 'P0001',
        detail = format('the amount went down from %s to %s: record the payment or leave the row out', left_now, due);
    end if;
    to_pay := -delta;
    insert into public.payments (customer_id, amount, currency, method, paid_at, received_by, note, import_row_id)
    values (p_customer, to_pay, cur, 'cash',
      (j.balance_date::timestamp + interval '12 hours') at time zone 'Asia/Hebron',
      me, format('دفعة حسب كشف Excel (%s، الصف %s): كان عليه %s وصار %s', j.file_name, r.row_no, left_now, due), r.id)
    returning id into pay;
    -- The oldest debts first, whatever they came from (the Excel, by hand, a policy).
    for o in
      select rb.id, rb.remaining
      from public.receivable_balances rb join public.receivables rr on rr.id = rb.id
      where rr.customer_id = p_customer and rr.currency = cur
        and rr.archived_at is null and rb.remaining > 0
      order by rr.due_on, rr.created_at
    loop
      exit when to_pay <= 0;
      part := least(o.remaining, to_pay);
      insert into public.payment_allocations (payment_id, receivable_id, amount) values (pay, o.id, part);
      to_pay := to_pay - part;
    end loop;
  end if;

  return jsonb_build_object('customer_id', p_customer, 'new_customer', false, 'update', true,
    'before', left_now::text, 'after', due::text, 'delta', delta::text,
    'receivable_id', rec, 'payment_id', pay, 'notes_added', cardinality(added));
end;
$$;

