-- The import never takes a dinar or dollar amount for shekels (22/11/2026).
--
-- The bug: import_parse_amount() drops currency words from the amount ("1500 دينار" → 1500), and
-- the office's ledger has no currency column, so the row was saved as ILS without a word. Same
-- when the amount is a plain number but the row says «دينار» somewhere else (the name cell, a note).
--
-- Now, after every row's checks (import_store_check), unless a person already chose the currency
-- for this row (fixes.currency):
--   1. The amount cells name one currency and nothing contradicts it → that currency, with a
--      warning saying so ("1500 دينار" is a dinar debt).
--   2. The amount cells name two currencies, or one the currency column contradicts → an error
--      on the currency: a person decides.
--   3. The amount says nothing, the row is taken as shekels, but a dinar or dollar word appears
--      anywhere else in the row → an error on the currency: a person decides.
-- The money is never converted or guessed: the person types the currency and the row is checked again.

-- The currencies a text names: ILS, JOD, USD (none: empty).
create function public.import_currencies_in(p text)
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(array_agg(c order by c), '{}')
  from (
    select 'ILS' as c where p ~* '(₪|شيكل|شيقل|شواكل|ش\.ج|\mnis\M|\mils\M)'
    union all
    select 'JOD' where p ~* '(دينار|دنانير|\mjod\M|\mjd\M|د\.أ)'
    union all
    select 'USD' where p ~* '(دولار|\$|\musd\M)'
  ) x
$$;

create function public.import_currency_guard(p_raw jsonb, p_fixes jsonb, p_mapping jsonb, p_res jsonb)
returns jsonb
language plpgsql immutable
set search_path = ''
as $$
declare
  parsed jsonb := p_res -> 'parsed';
  issues jsonb := p_res -> 'issues';
  col text := public.import_value(p_raw, p_fixes, p_mapping, 'currency');
  col_cur text := case when col is not null then public.import_parse_currency(col) end;
  amount_text text := concat_ws(' ',
    public.import_value(p_raw, p_fixes, p_mapping, 'premium'),
    public.import_value(p_raw, p_fixes, p_mapping, 'paid'),
    public.import_value(p_raw, p_fixes, p_mapping, 'remaining'));
  in_amount text[] := public.import_currencies_in(amount_text);
  in_row text[];
  has_money boolean := parsed ->> 'due' is not null or parsed ->> 'paid' is not null;
  lvl text;
  label text;
begin
  -- A person chose the currency for this row: theirs stands.
  if p_fixes ? 'currency' or not has_money then
    return p_res;
  end if;

  if cardinality(in_amount) > 1 or (cardinality(in_amount) = 1 and col_cur is not null and col_cur <> in_amount[1]) then
    issues := issues || jsonb_build_object('field', 'currency', 'level', 'error',
      'message', 'المبلغ مكتوب بعملة غير عملة الصف: حددي العملة (ILS أو JOD أو USD)', 'value', amount_text);
  elsif cardinality(in_amount) = 1 then
    label := case in_amount[1] when 'JOD' then 'دينار' when 'USD' then 'دولار' else 'شيكل' end;
    parsed := parsed || jsonb_build_object('currency', in_amount[1]);
    if col_cur is null and in_amount[1] <> 'ILS' then
      issues := issues || jsonb_build_object('field', 'currency', 'level', 'warning',
        'message', format('المبلغ مكتوب بالـ%s، فانحفظ %s', label, label), 'value', amount_text);
    end if;
  elsif col_cur is null and coalesce(parsed ->> 'currency', 'ILS') = 'ILS' then
    -- Shekels only because nothing said otherwise: any dinar or dollar word in the row stops it.
    select public.import_currencies_in(string_agg(v.value, ' ')) into in_row
    from jsonb_each_text(p_raw) v;
    if 'JOD' = any (in_row) or 'USD' = any (in_row) then
      label := case when 'JOD' = any (in_row) then 'دينار' else 'دولار' end;
      issues := issues || jsonb_build_object('field', 'currency', 'level', 'error',
        'message', format('مكتوب «%s» بالصف والمبلغ رح ينحفظ بالشيكل: حددي العملة (ILS أو JOD أو USD)', label),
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
  update public.import_rows
     set parsed = res -> 'parsed',
         issues = res -> 'issues',
         status = res ->> 'status',
         resolution = case
           when r.resolution = 'skip' then 'skip'
           when res ->> 'status' = 'duplicate' then r.resolution
         end
   where id = p_row;
  return res;
end;
$$;

revoke execute on function public.import_currencies_in(text), public.import_currency_guard(jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.import_currencies_in(text), public.import_currency_guard(jsonb, jsonb, jsonb, jsonb) to authenticated, service_role;
