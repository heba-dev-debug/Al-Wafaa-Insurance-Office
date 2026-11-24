-- The office's Excel is the source: the import takes it as it is, without stopping (24/11/2026).
--
-- The owner: thousands of rows, a few dozen of them odd, and the import stopped on each one for a
-- person. Now every row is decided by the database the moment it is checked, and the commit never
-- waits. Nothing is lost: what couldn't be read goes into the customer's notes word for word.
--
-- A row with an error, unless a person already corrected that field (their correction stands):
--   * no name, but an amount → the customer is «بدون اسم (صف N)», to be renamed later;
--   * no name and no amount (a page number alone, an empty line) → left out, nothing to import;
--   * a phone, amount or date that can't be read → left empty, and the cell's text goes to notes;
--   * a dinar or dollar word in the row but a plain amount → the currency the row names (dinar
--     first), never shekels by default (the 22/11 disaster), said in the notes;
--   * anything still wrong after that → left out (it stays in the import under «مستبعدة»).
-- A row that matches a customer from an earlier import:
--   * duplicate → merged into that customer;
--   * the amount went down (a payment in the ledger) → the payment is recorded («دفعة بالفرق»).
-- A person can still change any of it on the review page before the commit.

-- The whole check of one row with the given corrections.
create function public.import_check_full(p_job uuid, p_row_no integer, p_raw jsonb, p_fixes jsonb, p_mapping jsonb, p_hash text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  res jsonb;
begin
  res := public.import_check_row(p_job, p_row_no, p_raw, p_fixes, p_mapping, p_hash);
  res := public.import_currency_guard(p_raw, p_fixes, p_mapping, res);
  return public.import_update_check(p_job, p_row_no, p_hash, res);
end;
$$;

-- The corrections the database makes for a row's errors (empty: none it can make).
create function public.import_auto_fixes(p_row_no integer, p_raw jsonb, p_fixes jsonb, p_mapping jsonb, p_issues jsonb)
returns jsonb
language plpgsql immutable
set search_path = ''
as $$
declare
  fx jsonb := '{}';
  extra text[] := '{}';
  i jsonb;
  f text;
  v text;
  cur text;
  found text[];
  has_money boolean := coalesce(
    public.import_value(p_raw, p_fixes, p_mapping, 'premium'),
    public.import_value(p_raw, p_fixes, p_mapping, 'paid'),
    public.import_value(p_raw, p_fixes, p_mapping, 'remaining')) is not null;
begin
  for i in select * from jsonb_array_elements(p_issues) loop
    f := i ->> 'field';
    if i ->> 'level' <> 'error' or f is null or p_fixes ? f or fx ? f then
      continue;
    end if;
    if f = 'name' then
      if not has_money then
        return '{"_nothing": true}';
      end if;
      fx := fx || jsonb_build_object('name', format('بدون اسم (صف %s)', p_row_no));
    elsif f = 'currency' then
      select public.import_currencies_in(string_agg(x.value, ' ')) into found from jsonb_each_text(p_raw) x;
      cur := case when 'JOD' = any (found) then 'JOD' when 'USD' = any (found) then 'USD' else 'ILS' end;
      fx := fx || jsonb_build_object('currency', cur);
      extra := extra || format('العملة من Excel: %s (مكتوبة بالصف)',
        case cur when 'JOD' then 'دينار' when 'USD' then 'دولار' else 'شيكل' end);
    else
      v := public.import_value(p_raw, p_fixes, p_mapping, f);
      fx := fx || jsonb_build_object(f, '');
      if v is not null then
        extra := extra || format('%s من Excel (ما انقرأ): %s',
          case f when 'premium' then 'المبلغ' when 'paid' then 'المدفوع' when 'remaining' then 'الباقي'
                 when 'phone' then 'الهاتف' when 'phone2' then 'هاتف ثاني' when 'due_on' then 'التاريخ'
                 when 'expires_on' then 'الانتهاء' when 'starts_on' then 'البداية' else f end,
          v);
      end if;
    end if;
  end loop;
  if cardinality(extra) > 0 and not p_fixes ? 'notes' then
    fx := fx || jsonb_build_object('notes',
      left(concat_ws(E'\n', public.import_notes(p_raw, p_fixes, p_mapping), array_to_string(extra, E'\n')), 2000));
  end if;
  return fx;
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
  v_fixes jsonb;
  auto jsonb;
  st text;
  auto_res text;
  was jsonb;
  second jsonb;
  human_skip boolean;
  final text;
begin
  select * into r from public.import_rows where id = p_row;
  select * into j from public.import_jobs where id = r.job_id;
  v_fixes := r.fixes;
  res := public.import_check_full(r.job_id, r.row_no, r.raw, v_fixes, j.mapping, r.raw_hash);

  if res ->> 'status' = 'error' then
    auto := public.import_auto_fixes(r.row_no, r.raw, v_fixes, j.mapping, res -> 'issues');
    if auto ? '_nothing' then
      auto_res := 'skip';
    elsif auto <> '{}' then
      v_fixes := v_fixes || auto;
      -- What was wrong stays said, as a note of what the database did about it.
      select coalesce(jsonb_agg(jsonb_build_object('field', i ->> 'field', 'level', 'warning',
               'message', 'اتصلّح لحاله: ' || (i ->> 'message'), 'value', i -> 'value')), '[]')
        into was
        from jsonb_array_elements(res -> 'issues') i
       where i ->> 'level' = 'error';
      second := public.import_check_full(r.job_id, r.row_no, r.raw, v_fixes, j.mapping, r.raw_hash);
      if second ->> 'status' = 'error' then
        -- Still not importable: the row as it was, left out (below), the person's view unchanged.
        v_fixes := r.fixes;
      else
        res := jsonb_set(second, '{issues}', (second -> 'issues') || was);
      end if;
    end if;
  end if;

  st := res ->> 'status';
  if auto_res is null then
    auto_res := case
      when st = 'error' then 'skip'
      when st = 'duplicate' and res #>> '{parsed,match,customer_id}' is not null then 'merge:' || (res #>> '{parsed,match,customer_id}')
      when st = 'duplicate' then 'new'
      when st = 'conflict' and coalesce((res #>> '{parsed,update,delta}')::numeric, 0) < 0 then 'pay'
      when st = 'conflict' then 'skip'
    end;
  end if;

  -- A person's skip stands; the database's own is taken again from this check.
  human_skip := coalesce(r.resolution = 'skip', false) and not exists (
    select 1 from jsonb_array_elements(r.issues) i where i ->> 'message' like 'انستبعد لحاله%');
  final := case
    -- The same row as last time: out, unless a person had decided otherwise already.
    when (res #>> '{parsed,unchanged}')::boolean then coalesce(r.resolution, 'skip')
    when human_skip then 'skip'
    when st = 'duplicate' and r.resolution ~ '^(new|merge:)' then r.resolution
    when r.resolution = 'pay' and st = 'conflict' and (res #>> '{parsed,update,delta}')::numeric < 0 then 'pay'
    -- Nobody decided: the database does (24/11).
    else auto_res
  end;

  -- Left out by the database, not a person: said, so a person's correction can bring it back.
  if final = 'skip' and not human_skip and not coalesce((res #>> '{parsed,unchanged}')::boolean, false) then
    res := jsonb_set(res, '{issues}', (res -> 'issues') || jsonb_build_object('field', null, 'level', 'warning',
      'message', case when coalesce(auto ? '_nothing', false)
        then 'انستبعد لحاله: ما فيه اسم ولا مبلغ'
        else 'انستبعد لحاله: صححيه إذا بدّك ياه يدخل' end,
      'value', null));
  end if;

  update public.import_rows
     set parsed = res -> 'parsed',
         issues = res -> 'issues',
         status = st,
         fixes = v_fixes,
         resolution = final
   where id = p_row;
  return res;
end;
$$;

revoke execute on function public.import_check_full(uuid, integer, jsonb, jsonb, jsonb, text),
  public.import_auto_fixes(integer, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
