-- The daily update of the ledger (22/11/2026, D-47). The office keeps writing in its Excel ledger
-- every day: new customers at the bottom, amounts that go up (a new debt) or down (a payment), new
-- phones and notes. The same import screen now takes the updated file again, and only what
-- changed reaches the system. Nothing is counted twice.
--
-- For every row, after its usual checks (import_check_row, then the currency guard):
--   * The same row, letter for letter, was imported before → «ما تغيّر», left out on its own.
--   * A customer made by an earlier import has this name (the same row number decides between
--     two of the same name; otherwise a person picks) → an update of that customer, not a new one:
--       - the amount is compared with what the system says they still owe from the ledger,
--         in the row's currency (so a payment already recorded in the system isn't counted again);
--       - more → a new receivable for the difference («زيادة حسب كشف Excel»);
--       - less → a conflict: the manager either records a payment of the difference («سجّلي
--         الدفعة»), or leaves the row out. Money never goes down by itself;
--       - the same → only new phones and new note lines are added.
--   * Otherwise → a new customer, as before.
-- The reconciliation: new rows as before; for updated rows, after the commit, what each customer
-- still owes from the ledger must equal the file's amount, to the agora.

create index if not exists import_rows_name_norm_imported_idx on public.import_rows ((parsed ->> 'name_norm')) where status = 'imported';
create index if not exists import_rows_hash_imported_idx on public.import_rows (raw_hash) where status = 'imported';

-- A person's decision can now also be "pay": record the drop in the ledger as a payment.
alter table public.import_rows drop constraint if exists import_rows_resolution_check;
alter table public.import_rows add constraint import_rows_resolution_check
  check (resolution is null or resolution ~ '^(new|skip|pay|merge:[0-9a-f-]{36})$');

-- What a customer still owes from the ledger (receivables made by an import), in one currency.
create function public.import_ledger_remaining(p_customer uuid, p_currency text)
returns numeric
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(rb.remaining), 0)::numeric(14, 2)
  from public.receivable_balances rb
  join public.receivables rr on rr.id = rb.id
  where rr.customer_id = p_customer and rr.currency = p_currency
    and rr.import_row_id is not null and rr.archived_at is null
$$;

-- The row as an update of an earlier import, or the row as it was.
create function public.import_update_check(p_job uuid, p_row_no integer, p_raw_hash text, p_res jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  parsed jsonb := p_res -> 'parsed';
  issues jsonb := p_res -> 'issues';
  v_name_norm text := parsed ->> 'name_norm';
  cur text := coalesce(parsed ->> 'currency', 'ILS');
  due numeric(14, 2) := coalesce((parsed ->> 'due')::numeric, 0);
  same record;
  cand record;
  n_cand integer;
  target uuid;
  left_now numeric(14, 2);
  delta numeric(14, 2);
  lvl text;
begin
  -- Nothing to compare with before the first import is done.
  if not exists (select 1 from public.import_jobs where status = 'done' and id <> p_job) then
    return p_res;
  end if;

  -- The very same row was imported before.
  select (x.created_ids ->> 'customer_id')::uuid as customer_id, x.row_no, jb.file_name into same
  from public.import_rows x
  join public.import_jobs jb on jb.id = x.job_id
  join public.customers c on c.id = (x.created_ids ->> 'customer_id')::uuid and c.archived_at is null
  where x.status = 'imported' and x.raw_hash = p_raw_hash and jb.status = 'done' and x.job_id <> p_job
  order by x.created_at desc
  limit 1;
  if same.customer_id is not null then
    parsed := parsed || jsonb_build_object('unchanged', true, 'update', jsonb_build_object(
      'customer_id', same.customer_id, 'prev_file', same.file_name, 'prev_row', same.row_no));
    issues := issues || jsonb_build_object('field', null, 'level', 'warning',
      'message', format('ما تغيّر من آخر استيراد (%s، الصف %s): ما رح يندخل مرة ثانية', same.file_name, same.row_no),
      'value', null);
    return jsonb_build_object('status', p_res ->> 'status', 'parsed', parsed, 'issues', issues);
  end if;

  if v_name_norm is null then
    return p_res;
  end if;

  -- Customers made by an earlier import with this name, with the row they came from.
  select count(*) into n_cand
  from (
    select distinct (x.created_ids ->> 'customer_id')
    from public.import_rows x
    join public.import_jobs jb on jb.id = x.job_id
    join public.customers c on c.id = (x.created_ids ->> 'customer_id')::uuid and c.archived_at is null
    where x.status = 'imported' and x.parsed ->> 'name_norm' = v_name_norm and jb.status = 'done' and x.job_id <> p_job
  ) s;
  if n_cand = 0 then
    return p_res;
  end if;

  -- One of them, or the one that was on this same row last time.
  select c.id, c.number, c.full_name, x.row_no, jb.file_name into cand
  from public.import_rows x
  join public.import_jobs jb on jb.id = x.job_id
  join public.customers c on c.id = (x.created_ids ->> 'customer_id')::uuid and c.archived_at is null
  where x.status = 'imported' and x.parsed ->> 'name_norm' = v_name_norm and jb.status = 'done' and x.job_id <> p_job
    and (n_cand = 1 or x.row_no = p_row_no)
  order by x.created_at desc
  limit 1;

  -- The system's own "existing customer" match is replaced by this one.
  select coalesce(jsonb_agg(i), '[]') into issues
  from jsonb_array_elements(issues) i
  where not (i ->> 'level' = 'duplicate' and i ->> 'message' like '%لعميل موجود%');
  parsed := parsed - 'match';

  if cand.id is null then
    -- Two or more of that name and none on this row: a person picks (merge) or makes a new one.
    select c.id, c.number, c.full_name into cand
    from public.import_rows x
    join public.import_jobs jb on jb.id = x.job_id
    join public.customers c on c.id = (x.created_ids ->> 'customer_id')::uuid and c.archived_at is null
    where x.status = 'imported' and x.parsed ->> 'name_norm' = v_name_norm and jb.status = 'done' and x.job_id <> p_job
    order by x.created_at desc
    limit 1;
    parsed := parsed || jsonb_build_object('match', jsonb_build_object(
      'customer_id', cand.id, 'number', cand.number, 'name', cand.full_name, 'reason', 'نفس الاسم من استيراد سابق'));
    issues := issues || jsonb_build_object('field', 'name', 'level', 'duplicate',
      'message', format('في %s عملاء بهالاسم من استيراد سابق: اختاري مين (%s واحد منهم) أو جديد', n_cand, cand.number),
      'value', parsed ->> 'name');
  else
    target := cand.id;
    left_now := public.import_ledger_remaining(target, cur);
    delta := due - left_now;
    parsed := parsed || jsonb_build_object('update', jsonb_build_object(
      'customer_id', target, 'number', cand.number, 'name', cand.full_name,
      'prev_file', cand.file_name, 'prev_row', cand.row_no,
      'remaining', left_now::text, 'delta', delta::text));
    if delta > 0 then
      issues := issues || jsonb_build_object('field', 'premium', 'level', 'warning',
        'message', format('تحديث لـ%s: كان عليه %s، وصار %s، فبتنضاف ذمة بالفرق %s', cand.number, left_now, due, delta),
        'value', null);
    elsif delta < 0 then
      issues := issues || jsonb_build_object('field', 'premium', 'level', 'conflict',
        'message', format('تحديث لـ%s: كان عليه %s، وصار %s. إذا دفع %s، سجّلي الدفعة، وإلا استبعدي الصف', cand.number, left_now, due, -delta),
        'value', null);
    else
      issues := issues || jsonb_build_object('field', null, 'level', 'warning',
        'message', format('تحديث لـ%s: المبلغ نفسه، بتنضاف الأرقام والملاحظات الجديدة بس', cand.number),
        'value', null);
    end if;
  end if;

  select case
    when bool_or(i ->> 'level' = 'error') then 'error'
    when bool_or(i ->> 'level' = 'conflict') then 'conflict'
    when bool_or(i ->> 'level' = 'duplicate') then 'duplicate'
    else 'valid'
  end into lvl
  from jsonb_array_elements(issues || '[{"level": "none"}]'::jsonb) i;

  return jsonb_build_object('status', lvl, 'parsed', parsed, 'issues', issues);
end;
$$;

create or replace function public.import_store_check(p_row uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.import_rows;
  j public.import_jobs;
  res jsonb;
begin
  select * into r from public.import_rows where id = p_row;
  select * into j from public.import_jobs where id = r.job_id;
  res := public.import_check_row(r.job_id, r.row_no, r.raw, r.fixes, j.mapping, r.raw_hash);
  res := public.import_currency_guard(r.raw, r.fixes, j.mapping, res);
  res := public.import_update_check(r.job_id, r.row_no, r.raw_hash, res);
  update public.import_rows
     set parsed = res -> 'parsed',
         issues = res -> 'issues',
         status = res ->> 'status',
         resolution = case
           -- The same row as last time: out, unless a person had decided otherwise already.
           when (res #>> '{parsed,unchanged}')::boolean then coalesce(r.resolution, 'skip')
           when r.resolution = 'skip' then 'skip'
           when res ->> 'status' = 'duplicate' then r.resolution
           when r.resolution = 'pay' and res ->> 'status' = 'conflict' and (res #>> '{parsed,update,delta}')::numeric < 0 then 'pay'
         end
   where id = p_row;
  return res;
end;
$$;

-- Decisions: skip, new, merge (a duplicate), or pay (an updated customer whose amount went down).
create or replace function public.import_resolve_row(p_row uuid, p_resolution text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.import_rows;
  j public.import_jobs;
  target uuid;
begin
  perform public.import_check_access();
  select * into r from public.import_rows where id = p_row for update;
  if r.id is null then
    raise exception 'not_found' using errcode = 'P0001', detail = 'row not found';
  end if;
  select * into j from public.import_jobs where id = r.job_id;
  if j.status <> 'review' or j.archived_at is not null or r.status = 'imported' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'decisions are taken while the import is in review';
  end if;
  if p_resolution is not null and p_resolution !~ '^(new|skip|pay|merge:[0-9a-f-]{36})$' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'skip, new, pay or merge:<customer>';
  end if;
  if p_resolution ~ '^(new|merge:)' and r.status <> 'duplicate' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'new or merge is for a duplicate row';
  end if;
  if p_resolution = 'pay' and not (r.status = 'conflict' and coalesce((r.parsed #>> '{update,delta}')::numeric, 0) < 0) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'pay is for an updated customer whose amount went down';
  end if;
  if p_resolution is null and coalesce((r.parsed ->> 'unchanged')::boolean, false) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'this row was imported before, unchanged';
  end if;
  if p_resolution ~ '^merge:' then
    target := substr(p_resolution, 7)::uuid;
    if not exists (select 1 from public.customers c where c.id = target and c.archived_at is null) then
      raise exception 'not_found' using errcode = 'P0001', detail = 'the customer to merge into is not there';
    end if;
  end if;
  update public.import_rows set resolution = p_resolution where id = p_row;
end;
$$;

-- A conflict row decided "pay" is ready; any other conflict still waits.
create or replace function public.import_commit_start(p_job uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  j public.import_jobs;
  waiting integer;
  to_import integer;
begin
  perform public.import_commit_access();
  select * into j from public.import_jobs where id = p_job for update;
  if j.id is null then
    raise exception 'not_found' using errcode = 'P0001', detail = 'import not found';
  end if;
  if j.status <> 'review' or j.archived_at is not null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('the import is %s', j.status);
  end if;
  select count(*) into waiting from public.import_rows
  where job_id = p_job and resolution is distinct from 'skip'
    and (status in ('error', 'pending')
      or (status = 'conflict' and resolution is distinct from 'pay')
      or (status = 'duplicate' and resolution is null));
  if waiting > 0 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('%s rows still need a decision', waiting);
  end if;
  select count(*) into to_import from public.import_rows where job_id = p_job and resolution is distinct from 'skip';
  if to_import = 0 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'nothing to import';
  end if;
  if exists (
    select 1 from public.import_rows
    where job_id = p_job and resolution is distinct from 'skip'
      and (coalesce((parsed ->> 'due')::numeric, 0) > 0 or coalesce((parsed #>> '{update,delta}')::numeric, 0) <> 0)
  ) and (j.balance_date is null or j.balance_date > public.today_hebron() - 1) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the balance date is needed, before today';
  end if;
  update public.import_jobs set status = 'committing' where id = p_job;
  perform public.audit_event('import', 'import_jobs', p_job, 'بداية الاعتماد',
    jsonb_build_object('file_name', j.file_name, 'rows', to_import));
  return jsonb_build_object('rows', to_import);
end;
$$;

-- One updated customer: new phones and note lines, and the money's difference.
create function public.import_commit_update(p_row uuid, p_customer uuid)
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
    -- The oldest ledger debts first.
    for o in
      select rb.id, rb.remaining
      from public.receivable_balances rb join public.receivables rr on rr.id = rb.id
      where rr.customer_id = p_customer and rr.currency = cur and rr.import_row_id is not null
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

-- Which way a row goes: an update of a customer the ledger made before, or the usual commit.
create function public.import_commit_any(p_row uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.import_rows;
  target uuid;
begin
  select * into r from public.import_rows where id = p_row;
  target := case
    when r.resolution like 'merge:%' then substr(r.resolution, 7)::uuid
    when r.resolution is null or r.resolution = 'pay' then (r.parsed #>> '{update,customer_id}')::uuid
  end;
  if target is not null and exists (
    select 1 from public.receivables rr where rr.customer_id = target and rr.import_row_id is not null
  ) or (target is not null and r.parsed ? 'update') then
    return public.import_commit_update(p_row, target);
  end if;
  return public.import_commit_one(p_row);
end;
$$;

create or replace function public.import_commit_rows(p_job uuid, p_after integer default 0, p_limit integer default 500)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  j public.import_jobs;
  r record;
  ids jsonb;
  last_row integer := coalesce(p_after, 0);
  n integer := 0;
  err_detail text;
  err_message text;
begin
  perform public.import_commit_access();
  select * into j from public.import_jobs where id = p_job for update;
  if j.id is null or j.status <> 'committing' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the import isn''t being committed';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'commit 1 to 1000 rows at a time';
  end if;

  for r in
    select id, row_no, resolution from public.import_rows
    where job_id = p_job and row_no > coalesce(p_after, 0) and status not in ('imported', 'excluded')
      and (status <> 'error' or resolution = 'skip')
    order by row_no
    limit p_limit
  loop
    n := n + 1;
    last_row := r.row_no;
    if r.resolution = 'skip' then
      update public.import_rows set status = 'excluded' where id = r.id;
      continue;
    end if;
    begin
      set constraints all deferred;
      ids := public.import_commit_any(r.id);
      set constraints all immediate;
      update public.import_rows set status = 'imported', created_ids = ids where id = r.id;
    exception when others then
      get stacked diagnostics err_message = message_text, err_detail = pg_exception_detail;
      update public.import_rows
         set status = 'error',
             issues = issues || jsonb_build_object('field', null, 'level', 'error',
               'message', 'ما انحفظ وقت الاعتماد', 'value', left(coalesce(nullif(err_detail, ''), err_message), 300))
       where id = r.id;
    end;
  end loop;
  return jsonb_build_object('done', n < p_limit, 'last_row', last_row);
end;
$$;

-- The reconciliation, with updated customers checked one by one.
create or replace function public.import_commit_finish(p_job uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  j public.import_jobs;
  counts jsonb;
  money jsonb := '{}';
  cur text;
  excel jsonb;
  m record;
  ok boolean := true;
  res jsonb;
  upd jsonb;
begin
  perform public.import_commit_access();
  select * into j from public.import_jobs where id = p_job for update;
  if j.id is null or j.status <> 'committing' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the import isn''t being committed';
  end if;
  if exists (select 1 from public.import_rows where job_id = p_job and status not in ('imported', 'excluded', 'error')) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'rows are still waiting to be committed';
  end if;

  select jsonb_build_object(
    'read', count(*),
    'imported', count(*) filter (where status = 'imported'),
    'excluded', count(*) filter (where status = 'excluded'),
    'rejected', count(*) filter (where status = 'error'),
    'unchanged', count(*) filter (where status = 'excluded' and coalesce((parsed ->> 'unchanged')::boolean, false)),
    'updated', count(*) filter (where status = 'imported' and (created_ids ->> 'update')::boolean),
    'customers_new', count(distinct created_ids ->> 'customer_id') filter (where (created_ids ->> 'new_customer')::boolean),
    'customers_merged', count(distinct created_ids ->> 'customer_id')
      filter (where not (created_ids ->> 'new_customer')::boolean and not coalesce((created_ids ->> 'update')::boolean, false)),
    'vehicles', count(distinct created_ids ->> 'vehicle_id'),
    'policies', count(created_ids ->> 'policy_id'),
    'policies_in_system', (
      select count(*) from public.policies p
      where p.id in (select (x.created_ids ->> 'policy_id')::uuid from public.import_rows x where x.job_id = p_job and x.created_ids ->> 'policy_id' is not null)
    ),
    'excel_rows', (j.sums ->> 'rows')::integer
  ) into counts
  from public.import_rows where job_id = p_job;

  if (counts ->> 'read')::integer <> (counts ->> 'imported')::integer + (counts ->> 'excluded')::integer + (counts ->> 'rejected')::integer
     or (counts ->> 'read')::integer <> coalesce((counts ->> 'excel_rows')::integer, -1)
     or (counts ->> 'policies')::integer <> (counts ->> 'policies_in_system')::integer then
    ok := false;
  end if;

  -- New rows: what Excel said = what wasn't imported + what the system has now − corrections.
  -- Updated rows are taken out of both sides here, and checked one by one below.
  for cur in
    select distinct c from (
      select jsonb_object_keys(coalesce(j.sums -> 'by_currency', '{}')) as c
      union select parsed ->> 'currency' from public.import_rows where job_id = p_job and parsed ->> 'currency' is not null
    ) s
  loop
    excel := coalesce(j.sums #> array['by_currency', cur], '{}');
    select
      (coalesce((excel ->> 'due')::numeric, 0)
        - coalesce(sum((x.parsed #>> '{orig,due}')::numeric) filter (where x.status = 'imported' and (x.created_ids ->> 'update')::boolean), 0))::numeric(14, 2) as excel_due,
      (coalesce((excel ->> 'paid')::numeric, 0)
        - coalesce(sum((x.parsed #>> '{orig,paid}')::numeric) filter (where x.status = 'imported' and (x.created_ids ->> 'update')::boolean), 0))::numeric(14, 2) as excel_paid,
      coalesce(sum((x.parsed #>> '{orig,due}')::numeric) filter (where x.status <> 'imported'), 0)::numeric(14, 2) as left_out_due,
      coalesce(sum((x.parsed #>> '{orig,paid}')::numeric) filter (where x.status <> 'imported'), 0)::numeric(14, 2) as left_out_paid,
      coalesce(sum(coalesce((x.parsed ->> 'due')::numeric, 0) - coalesce((x.parsed #>> '{orig,due}')::numeric, 0))
        filter (where x.status = 'imported' and not coalesce((x.created_ids ->> 'update')::boolean, false)), 0)::numeric(14, 2) as fixed_due,
      coalesce(sum(coalesce((x.parsed ->> 'paid')::numeric, 0) - coalesce((x.parsed #>> '{orig,paid}')::numeric, 0))
        filter (where x.status = 'imported' and not coalesce((x.created_ids ->> 'update')::boolean, false)), 0)::numeric(14, 2) as fixed_paid,
      (select coalesce(sum(rb.amount), 0) from public.receivable_balances rb
        join public.receivables rr on rr.id = rb.id
        join public.import_rows y on y.id = rr.import_row_id
        where y.job_id = p_job and rb.currency = cur and not coalesce((y.created_ids ->> 'update')::boolean, false))::numeric(14, 2) as system_due,
      (select coalesce(sum(pp.amount), 0) from public.payments pp
        join public.import_rows y on y.id = pp.import_row_id
        where y.job_id = p_job and pp.currency = cur and not coalesce((y.created_ids ->> 'update')::boolean, false)
          and not exists (select 1 from public.payment_reversals v where v.payment_id = pp.id))::numeric(14, 2) as system_paid,
      (select coalesce(sum(rb.remaining), 0) from public.receivable_balances rb
        join public.receivables rr on rr.id = rb.id
        join public.import_rows y on y.id = rr.import_row_id
        where y.job_id = p_job and rb.currency = cur and not coalesce((y.created_ids ->> 'update')::boolean, false))::numeric(14, 2) as system_left
    into m
    from public.import_rows x
    where x.job_id = p_job and x.parsed ->> 'currency' = cur;

    money := money || jsonb_build_object(cur, jsonb_build_object(
      'due', jsonb_build_object('excel', m.excel_due::text, 'left_out', m.left_out_due::text, 'corrected', m.fixed_due::text,
        'system', m.system_due::text, 'difference', (m.excel_due - m.left_out_due + m.fixed_due - m.system_due)::text),
      'paid', jsonb_build_object('excel', m.excel_paid::text, 'left_out', m.left_out_paid::text, 'corrected', m.fixed_paid::text,
        'system', m.system_paid::text, 'difference', (m.excel_paid - m.left_out_paid + m.fixed_paid - m.system_paid)::text),
      'remaining', jsonb_build_object(
        'excel', (m.excel_due - m.excel_paid)::text,
        'system', m.system_left::text,
        'difference', ((m.excel_due - m.left_out_due + m.fixed_due) - (m.excel_paid - m.left_out_paid + m.fixed_paid) - m.system_left)::text)
    ));
    if m.excel_due - m.left_out_due + m.fixed_due <> m.system_due
       or m.excel_paid - m.left_out_paid + m.fixed_paid <> m.system_paid
       or (m.excel_due - m.left_out_due + m.fixed_due) - (m.excel_paid - m.left_out_paid + m.fixed_paid) <> m.system_left then
      ok := false;
    end if;
  end loop;

  -- Updated customers: each one now owes from the ledger exactly what the file says.
  select jsonb_build_object(
    'rows', count(*),
    'increases', count(*) filter (where (x.created_ids ->> 'delta')::numeric > 0),
    'payments', count(*) filter (where (x.created_ids ->> 'delta')::numeric < 0),
    'mismatches', coalesce(jsonb_agg(jsonb_build_object('row', x.row_no, 'customer_id', x.created_ids ->> 'customer_id',
        'excel', coalesce((x.parsed ->> 'due')::numeric, 0)::numeric(14, 2)::text,
        'system', public.import_ledger_remaining((x.created_ids ->> 'customer_id')::uuid, x.parsed ->> 'currency')::text))
      filter (where public.import_ledger_remaining((x.created_ids ->> 'customer_id')::uuid, x.parsed ->> 'currency')
                    <> coalesce((x.parsed ->> 'due')::numeric, 0)), '[]')
  ) into upd
  from public.import_rows x
  where x.job_id = p_job and x.status = 'imported' and (x.created_ids ->> 'update')::boolean;
  if jsonb_array_length(upd -> 'mismatches') > 0 then
    ok := false;
  end if;

  res := jsonb_build_object('ok', ok, 'counts', counts, 'money', money, 'updates', upd, 'at', now());
  if ok then
    update public.import_jobs set result = res, status = 'done', committed_at = now(), committed_by = me where id = p_job;
  else
    update public.import_jobs set result = res, status = 'failed' where id = p_job;
  end if;
  perform public.audit_event('import', 'import_jobs', p_job, case when ok then 'تم الاعتماد والمطابقة' else 'الاعتماد فيه فرق' end, res);
  return res;
end;
$$;

revoke execute on function
  public.import_ledger_remaining(uuid, text),
  public.import_update_check(uuid, integer, text, jsonb),
  public.import_commit_update(uuid, uuid),
  public.import_commit_any(uuid)
from public, anon, authenticated, service_role;
