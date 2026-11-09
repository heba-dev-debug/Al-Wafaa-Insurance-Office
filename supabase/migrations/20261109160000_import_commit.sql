-- 8.6 The import's commit and reconciliation (D-31, DATA-IMPORT.md sections 3, 5 and 6).
--
-- The calls, by the manager (the import permission and the owner role, PLAN-A 8.5):
--   import_commit_start(job)               every row decided, a balance date when there's money;
--                                          the job moves from 'review' to 'committing'
--   import_commit_rows(job, after, limit)  500 rows a call. Each row is its own all-or-nothing
--                                          step: a row that fails is marked 'error' with the
--                                          reason, its records are undone, and the rest go on
--   import_commit_finish(job)              the reconciliation in result; 'done' only when every
--                                          count and every sum agrees, else 'failed' for the manager
--
-- What one row makes: the customer (new, grouped with an earlier new one of this file by
-- phone, or the one chosen for merge), the vehicle, the policy, a receivable for what is owed,
-- and one payment for what was paid ("رصيد منقول من Excel", cash, dated at the policy's start
-- or the file's balance date, never today, so no day's cashbox changes). The money goes through
-- the same tables and checks as any payment (D-15); receivables and payments point back at
-- their import row.

alter table public.receivables add column import_row_id uuid references public.import_rows (id);
alter table public.payments add column import_row_id uuid references public.import_rows (id);
create index receivables_import_row_idx on public.receivables (import_row_id) where import_row_id is not null;
create index payments_import_row_idx on public.payments (import_row_id) where import_row_id is not null;
-- The wizard asks for the balance date with the file (8.2).
grant insert (balance_date) on public.import_jobs to authenticated;

create index import_rows_job_customer_idx on public.import_rows (job_id, (created_ids ->> 'customer_id'))
  where created_ids is not null;

-- One row's records. Raises on anything wrong; the caller undoes the row.
create function public.import_commit_one(p_row uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  r public.import_rows;
  j public.import_jobs;
  p jsonb;
  phones text[];
  ph text;
  cust uuid;
  new_cust boolean := false;
  v_id text;
  v_plate text;
  veh uuid;
  veh_owner uuid;
  pol uuid;
  t_subject text;
  t_name text;
  rec uuid;
  pay uuid;
  due numeric(14, 2);
  paid numeric(14, 2);
  on_day date;
begin
  select * into r from public.import_rows where id = p_row;
  select * into j from public.import_jobs where id = r.job_id;
  p := r.parsed;
  phones := array(select jsonb_array_elements_text(coalesce(p -> 'phones', '[]')));

  -- The customer.
  if r.resolution like 'merge:%' then
    cust := substr(r.resolution, 7)::uuid;
    if not exists (select 1 from public.customers c where c.id = cust and c.archived_at is null) then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the customer to merge into is gone';
    end if;
  else
    -- A new customer of this same file with one of these phones: the same person.
    select cp.customer_id into cust
    from public.customer_phones cp
    where cp.phone = any (phones) and cp.archived_at is null
      and exists (
        select 1 from public.import_rows x
        where x.job_id = r.job_id and x.created_ids ->> 'customer_id' = cp.customer_id::text
          and (x.created_ids ->> 'new_customer')::boolean
      )
    limit 1;
    if cust is null then
      insert into public.customers (full_name, area, address, notes)
      values (
        p ->> 'name',
        nullif(p ->> 'area', ''),
        public.import_value(r.raw, r.fixes, j.mapping, 'address'),
        public.import_value(r.raw, r.fixes, j.mapping, 'notes')
      )
      returning id into cust;
      new_cust := true;
    end if;
  end if;

  -- Phones it doesn't have yet; the first is the main one for a new customer.
  foreach ph in array phones loop
    if not exists (select 1 from public.customer_phones cp where cp.customer_id = cust and cp.phone = ph and cp.archived_at is null) then
      insert into public.customer_phones (customer_id, phone, is_primary)
      values (cust, ph, not exists (select 1 from public.customer_phones cp where cp.customer_id = cust and cp.is_primary and cp.archived_at is null));
    end if;
  end loop;

  -- The identity number, only when the customer has none (nothing old changes by itself).
  v_id := public.import_value(r.raw, r.fixes, j.mapping, 'national_id');
  if v_id is not null and not exists (select 1 from public.customer_identities i where i.customer_id = cust and i.archived_at is null) then
    perform public.set_identity(cust, 'national_id', v_id);
  end if;

  -- The vehicle: the one with this plate if it's this customer's, else a new one.
  v_plate := nullif(p ->> 'plate', '');
  if v_plate is not null then
    select v.id, v.customer_id into veh, veh_owner
    from public.vehicles v where v.plate_norm = public.normalize_plate(v_plate) and v.archived_at is null;
    if veh is not null and veh_owner <> cust then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the car is another customer''s';
    end if;
    if veh is null then
      insert into public.vehicles (customer_id, plate, make, model, year)
      values (
        cust, v_plate,
        public.import_value(r.raw, r.fixes, j.mapping, 'vehicle_make'),
        public.import_value(r.raw, r.fixes, j.mapping, 'vehicle_model'),
        public.import_value(r.raw, r.fixes, j.mapping, 'vehicle_year')::integer
      )
      returning id into veh;
    end if;
  end if;

  due := (p ->> 'due')::numeric(14, 2);
  paid := (p ->> 'paid')::numeric(14, 2);

  -- The policy.
  if (p ->> 'policy')::boolean then
    select t.subject, t.name into t_subject, t_name from public.insurance_types t where t.id = (p ->> 'type_id')::uuid;
    insert into public.policies (
      number, customer_id, type_id, company_id, vehicle_id, issued_on, starts_on, expires_on,
      premium, currency, status, responsible_staff_id, notes
    ) values (
      p ->> 'policy_number', cust, (p ->> 'type_id')::uuid, (p ->> 'company_id')::uuid,
      case when t_subject = 'vehicle' then veh end,
      (p ->> 'issued_on')::date, (p ->> 'starts_on')::date, (p ->> 'expires_on')::date,
      coalesce(due, 0), p ->> 'currency', 'active', me, 'مستوردة من Excel'
    )
    returning id into pol;
  end if;

  -- The money (section 5): a receivable for what is owed, one payment for what was paid.
  if coalesce(due, 0) > 0 then
    on_day := least(coalesce((p ->> 'starts_on')::date, j.balance_date), j.balance_date);
    insert into public.receivables (customer_id, policy_id, description, amount, currency, due_on, responsible_staff_id, notes, import_row_id)
    values (
      cust, pol,
      case when pol is not null then left(format('قسط بوليصة %s رقم %s', t_name, p ->> 'policy_number'), 300)
           else 'رصيد منقول من Excel' end,
      due, p ->> 'currency', coalesce((p ->> 'starts_on')::date, j.balance_date), me,
      format('من استيراد Excel: %s، الصف %s', j.file_name, r.row_no), r.id
    )
    returning id into rec;
    if coalesce(paid, 0) > 0 then
      insert into public.payments (customer_id, amount, currency, method, paid_at, received_by, note, import_row_id)
      values (
        cust, paid, p ->> 'currency', 'cash',
        (on_day::timestamp + interval '12 hours') at time zone 'Asia/Hebron',
        me, 'رصيد منقول من Excel', r.id
      )
      returning id into pay;
      insert into public.payment_allocations (payment_id, receivable_id, amount) values (pay, rec, paid);
    end if;
  end if;

  return jsonb_build_object(
    'customer_id', cust, 'new_customer', new_cust, 'vehicle_id', veh, 'policy_id', pol,
    'receivable_id', rec, 'payment_id', pay
  );
end;
$$;

create function public.import_commit_access()
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.import_check_access();
  if public.staff_role() <> 'owner' then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'the manager commits an import';
  end if;
end;
$$;

create function public.import_commit_start(p_job uuid)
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
    and (status in ('error', 'conflict', 'pending') or (status = 'duplicate' and resolution is null));
  if waiting > 0 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('%s rows still need a decision', waiting);
  end if;
  select count(*) into to_import from public.import_rows where job_id = p_job and resolution is distinct from 'skip';
  if to_import = 0 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'nothing to import';
  end if;
  if exists (
    select 1 from public.import_rows
    where job_id = p_job and resolution is distinct from 'skip' and coalesce((parsed ->> 'due')::numeric, 0) > 0
  ) and (j.balance_date is null or j.balance_date > public.today_hebron() - 1) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the balance date is needed, before today';
  end if;
  update public.import_jobs set status = 'committing' where id = p_job;
  perform public.audit_event('import', 'import_jobs', p_job, 'بداية الاعتماد',
    jsonb_build_object('file_name', j.file_name, 'rows', to_import));
  return jsonb_build_object('rows', to_import);
end;
$$;

create function public.import_commit_rows(p_job uuid, p_after integer default 0, p_limit integer default 500)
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
      -- An error row here was skipped by a person, or failed in this commit already.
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
      -- The money checks wait for the end of the row, then run here, inside its own step.
      set constraints all deferred;
      ids := public.import_commit_one(r.id);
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

-- The reconciliation (section 6). Per currency: what Excel said = what wasn't imported (as
-- read) + what the system has now − corrections people made. Every difference must be 0.00.
create function public.import_commit_finish(p_job uuid)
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
    'customers_new', count(distinct created_ids ->> 'customer_id') filter (where (created_ids ->> 'new_customer')::boolean),
    'customers_merged', count(distinct created_ids ->> 'customer_id') filter (where not (created_ids ->> 'new_customer')::boolean),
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

  for cur in
    select distinct c from (
      select jsonb_object_keys(coalesce(j.sums -> 'by_currency', '{}')) as c
      union select parsed ->> 'currency' from public.import_rows where job_id = p_job and parsed ->> 'currency' is not null
    ) s
  loop
    excel := coalesce(j.sums #> array['by_currency', cur], '{}');
    select
      coalesce((excel ->> 'due')::numeric, 0)::numeric(14, 2) as excel_due,
      coalesce((excel ->> 'paid')::numeric, 0)::numeric(14, 2) as excel_paid,
      coalesce(sum((x.parsed #>> '{orig,due}')::numeric) filter (where x.status <> 'imported'), 0)::numeric(14, 2) as left_out_due,
      coalesce(sum((x.parsed #>> '{orig,paid}')::numeric) filter (where x.status <> 'imported'), 0)::numeric(14, 2) as left_out_paid,
      coalesce(sum(coalesce((x.parsed ->> 'due')::numeric, 0) - coalesce((x.parsed #>> '{orig,due}')::numeric, 0))
        filter (where x.status = 'imported'), 0)::numeric(14, 2) as fixed_due,
      coalesce(sum(coalesce((x.parsed ->> 'paid')::numeric, 0) - coalesce((x.parsed #>> '{orig,paid}')::numeric, 0))
        filter (where x.status = 'imported'), 0)::numeric(14, 2) as fixed_paid,
      (select coalesce(sum(rb.amount), 0) from public.receivable_balances rb
        join public.receivables rr on rr.id = rb.id
        join public.import_rows y on y.id = rr.import_row_id
        where y.job_id = p_job and rb.currency = cur)::numeric(14, 2) as system_due,
      (select coalesce(sum(pp.amount), 0) from public.payments pp
        join public.import_rows y on y.id = pp.import_row_id
        where y.job_id = p_job and pp.currency = cur
          and not exists (select 1 from public.payment_reversals v where v.payment_id = pp.id))::numeric(14, 2) as system_paid,
      (select coalesce(sum(rb.remaining), 0) from public.receivable_balances rb
        join public.receivables rr on rr.id = rb.id
        join public.import_rows y on y.id = rr.import_row_id
        where y.job_id = p_job and rb.currency = cur)::numeric(14, 2) as system_left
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

  res := jsonb_build_object('ok', ok, 'counts', counts, 'money', money, 'at', now());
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
  public.import_commit_one(uuid),
  public.import_commit_access(),
  public.import_commit_start(uuid),
  public.import_commit_rows(uuid, integer, integer),
  public.import_commit_finish(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.import_commit_start(uuid),
  public.import_commit_rows(uuid, integer, integer),
  public.import_commit_finish(uuid)
to authenticated;
