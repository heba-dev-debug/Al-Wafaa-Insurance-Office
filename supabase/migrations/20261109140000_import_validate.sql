-- 8.4 The import's checks (D-31, D-36): the database reads every row, says what's wrong in
-- Arabic, and finds what is repeated in the file or already in the system. Read with
-- docs/DATA-IMPORT.md, sections 4 and 5.
--
-- The calls, all as the person (the import permission, not followup):
--   import_validate(job, after_row, limit)  checks the next rows in order, 500 at a time (one
--       call stays well under the request time limit). The first call moves the job from
--       'uploading' to 'validating' after checking the mapping and that every row arrived; the
--       last one adds up the file's money and moves it to 'review'. Calling it again from row 0
--       while in review checks everything again.
--   import_fix_row(row, fixes)               a correction, field by field. raw stays as read;
--       fixes sit beside it and win. The row is checked again at once.
--   import_resolve_row(row, resolution)      a person's decision: skip, new, merge:<customer>.
--
-- Nothing is guessed silently: a missing start date (one year before the end) or a premium
-- worked out from paid + left is written as a warning on the row, and conflicts in the money
-- wait for a person (section 5). Nothing is rounded.

-- ---------------------------------------------------------------------------
-- Columns the checks need
-- ---------------------------------------------------------------------------

alter table public.import_rows
  -- Corrections by field ({"phone": "0599…"}): win over raw. A null removes a correction.
  add column fixes jsonb not null default '{}' check (jsonb_typeof(fixes) = 'object'),
  -- The same row twice in one file.
  add column raw_hash text generated always as (md5(raw::text)) stored;

create index import_rows_job_hash_idx on public.import_rows (job_id, raw_hash);
create index import_rows_job_policy_idx on public.import_rows (job_id, (parsed ->> 'policy_key'))
  where parsed ->> 'policy_key' is not null;

alter table public.import_jobs
  -- The file's money as read, before any correction, by currency (computed here, D-36).
  add column sums jsonb check (sums is null or jsonb_typeof(sums) = 'object'),
  -- "The file was last updated on": the date of a lump-sum payment with no policy date (section 5).
  add column balance_date date;

grant update (balance_date) on public.import_jobs to authenticated;
-- Decisions go through import_resolve_row, which checks them (merge into a live customer).
revoke update (resolution) on public.import_rows from authenticated;

-- A correction is a person's decision too, so the log gets it (values hidden, like raw).
drop trigger audit on public.import_rows;
create trigger audit after update on public.import_rows
  for each row when (old.resolution is distinct from new.resolution or old.fixes is distinct from new.fixes)
  execute function public.audit_trigger('raw', 'parsed', 'fixes');

-- balance_date is set before the commit, like the mapping.
create or replace function public.guard_import_job()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'uploading' or new.result is not null or new.committed_at is not null or new.sums is not null then
      raise exception 'a new import starts as uploading' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if old.status = 'done' or old.archived_at is not null then
    if new is distinct from old then
      raise exception 'this import is closed' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.storage_path is not null and new.storage_path is distinct from old.storage_path then
    raise exception 'the original file stays where it was' using errcode = 'restrict_violation';
  end if;
  if new.file_name is distinct from old.file_name or new.file_sha256 is distinct from old.file_sha256
     or new.file_size is distinct from old.file_size then
    raise exception 'the file of an import doesn''t change' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'uploading'
     and (new.sheet is distinct from old.sheet or new.mapping is distinct from old.mapping
          or new.totals is distinct from old.totals) then
    raise exception 'the sheet, mapping and totals are set while uploading' using errcode = 'restrict_violation';
  end if;
  if old.status in ('committing', 'failed') and new.balance_date is distinct from old.balance_date then
    raise exception 'the balance date is set before the commit' using errcode = 'restrict_violation';
  end if;
  if new.archived_at is not null and old.status in ('committing', 'done') then
    raise exception 'a committed import isn''t given up' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading one value
-- ---------------------------------------------------------------------------

-- The fields a column can be matched to (8.2). Keep in sync with IMPORT_FIELDS in lib/queries/types.ts.
create function public.import_fields()
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select array[
    'name', 'phone', 'phone2', 'national_id', 'area', 'address', 'notes',
    'plate', 'vehicle_make', 'vehicle_model', 'vehicle_year',
    'insurance_type', 'company', 'policy_number', 'issued_on', 'starts_on', 'expires_on',
    'premium', 'paid', 'remaining', 'currency'
  ]
$$;

-- A field's text: the correction if there is one, else the matched column of the row. Trimmed;
-- empty is null.
create function public.import_value(p_raw jsonb, p_fixes jsonb, p_mapping jsonb, p_field text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select nullif(btrim(
    case
      when p_fixes ? p_field then coalesce(p_fixes ->> p_field, '')
      else coalesce((select p_raw ->> m.key from jsonb_each_text(p_mapping) m where m.value = p_field limit 1), '')
    end
  ), '')
$$;

-- Dates as offices write them: an Excel date number, dd/mm/yyyy (03/04 is the 3rd of April),
-- d-m-yy, yyyy-mm-dd. A date that doesn't exist (31/02) says so.
create function public.import_parse_date(p text, out d date, out err text)
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  s text;
  m text[];
  y integer;
  mo integer;
  dd integer;
  n numeric;
begin
  if p is null or btrim(p) = '' then
    return;
  end if;
  s := btrim(translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'));
  if s ~ '^\d{4}-\d{2}-\d{2}[T ]' then
    s := left(s, 10);
  end if;

  if s ~ '^\d{4,5}(\.\d+)?$' then
    n := s::numeric;
    if n between 18264 and 73415 then -- 1950-01-01 … 2100-12-31
      d := date '1899-12-30' + floor(n)::integer;
    else
      err := 'تاريخ مش مفهوم';
    end if;
    return;
  end if;

  m := regexp_match(s, '^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})$');
  if m is not null then
    dd := m[1]::integer;
    mo := m[2]::integer;
    y := m[3]::integer;
    if length(m[3]) = 2 then
      y := case when y <= 50 then 2000 + y else 1900 + y end;
    end if;
  else
    m := regexp_match(s, '^(\d{4})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{1,2})$');
    if m is null then
      err := 'تاريخ مش مفهوم';
      return;
    end if;
    y := m[1]::integer;
    mo := m[2]::integer;
    dd := m[3]::integer;
  end if;

  if y not between 1950 and 2100 then
    err := 'السنة مش منطقية';
    return;
  end if;
  if mo not between 1 and 12 or dd not between 1 and 31 then
    err := 'تاريخ مش موجود';
    return;
  end if;
  begin
    d := make_date(y, mo, dd);
  exception when others then
    err := format('تاريخ مش موجود (%s/%s)', dd, mo);
  end;
end;
$$;

-- Money as written: 1,250 · 1250.5 · ₪1250 · ١٢٥٠ شيكل. Never negative, never more than two
-- decimals (a formula's 333.3333 goes to a person, it isn't rounded).
create function public.import_parse_amount(p text, out amt numeric, out err text)
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  s text;
begin
  if p is null or btrim(p) = '' then
    return;
  end if;
  s := translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫', '01234567890123456789.');
  s := regexp_replace(s, '(₪|شيكل|شيقل|ش\.ج|nis|ils|jod|usd|\$|دينار|دولار|\s|,|٬)', '', 'gi');
  if s = '' then
    err := 'مبلغ مش مفهوم';
    return;
  end if;
  if s ~ '^-' then
    err := 'المبلغ سالب';
    return;
  end if;
  if s !~ '^\d+(\.\d+)?$' then
    err := 'مبلغ مش مفهوم';
    return;
  end if;
  -- 1250.500 is 1250.5; 333.333 isn't 333.33.
  if s ~ '\.' then
    s := rtrim(rtrim(s, '0'), '.');
  end if;
  if s ~ '\.\d{3,}$' then
    err := 'المبلغ فيه أكثر من خانتين بعد الفاصلة';
    return;
  end if;
  if length(split_part(s, '.', 1)) > 12 then
    err := 'المبلغ كبير كثير';
    return;
  end if;
  amt := s::numeric(14, 2);
end;
$$;

-- ILS unless the file says otherwise.
create function public.import_parse_currency(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when p is null or btrim(p) = '' then 'ILS'
    when lower(btrim(p)) in ('ils', 'nis', '₪', 'شيكل', 'شيقل', 'شيكل جديد', 'ش.ج', 'ش') then 'ILS'
    when lower(btrim(p)) in ('jod', 'jd', 'دينار', 'دينار اردني', 'دينار أردني') then 'JOD'
    when lower(btrim(p)) in ('usd', '$', 'دولار', 'دولار امريكي', 'دولار أمريكي') then 'USD'
  end
$$;

-- One or two cells of phones, possibly several in one cell ("0599… / 0568…").
-- Every part that isn't a phone comes back in bad, as written.
create function public.import_parse_phones(p1 text, p2 text, out phones text[], out bad text[])
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  part text;
  sub text;
  n text;
  pieces text[];
  ok boolean;
begin
  phones := '{}';
  bad := '{}';
  foreach part in array regexp_split_to_array(coalesce(p1, '') || '|' || coalesce(p2, ''), '\s*[/,;|\n،]\s*|\s+و\s*|\s+-\s+') loop
    part := btrim(part);
    continue when part = '';
    n := public.normalize_phone(part);
    if n is not null then
      if not (n = any (phones)) then
        phones := phones || n;
      end if;
      continue;
    end if;
    -- "0599123456 0568774210": two numbers with only a space between them.
    pieces := regexp_split_to_array(part, '\s+');
    ok := cardinality(pieces) > 1;
    if ok then
      foreach sub in array pieces loop
        if public.normalize_phone(sub) is null then
          ok := false;
        end if;
      end loop;
    end if;
    if ok then
      foreach sub in array pieces loop
        n := public.normalize_phone(sub);
        if not (n = any (phones)) then
          phones := phones || n;
        end if;
      end loop;
    else
      bad := bad || part;
    end if;
  end loop;
end;
$$;

-- What is owed and what was paid, from the three money columns (section 5). Returns
-- {due, paid, issues}; due and paid are null when nothing can be read. Nothing is rounded,
-- and a disagreement is a conflict with the three numbers, never a guess.
create function public.import_money(p_premium text, p_paid text, p_remaining text)
returns jsonb
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  pr record;
  pd record;
  rm record;
  issues jsonb := '[]';
  due numeric(14, 2);
  paid numeric(14, 2);
begin
  select * into pr from public.import_parse_amount(p_premium);
  select * into pd from public.import_parse_amount(p_paid);
  select * into rm from public.import_parse_amount(p_remaining);
  if pr.err is not null then
    issues := issues || jsonb_build_object('field', 'premium', 'level', 'error', 'message', pr.err, 'value', p_premium);
  end if;
  if pd.err is not null then
    issues := issues || jsonb_build_object('field', 'paid', 'level', 'error', 'message', pd.err, 'value', p_paid);
  end if;
  if rm.err is not null then
    issues := issues || jsonb_build_object('field', 'remaining', 'level', 'error', 'message', rm.err, 'value', p_remaining);
  end if;
  if jsonb_array_length(issues) > 0 or (pr.amt is null and pd.amt is null and rm.amt is null) then
    return jsonb_build_object('due', null, 'paid', null, 'issues', issues);
  end if;

  if pr.amt is null then
    if pd.amt is not null and rm.amt is null then
      return jsonb_build_object('due', null, 'paid', null, 'issues', jsonb_build_array(jsonb_build_object(
        'field', 'premium', 'level', 'conflict', 'message', 'في مدفوع بدون مطلوب', 'value', p_paid)));
    end if;
    due := coalesce(pd.amt, 0) + rm.amt;
    paid := coalesce(pd.amt, 0);
    issues := issues || jsonb_build_object('field', 'premium', 'level', 'warning',
      'message', 'المطلوب مش مكتوب: اعتبرناه المدفوع + الباقي', 'value', due::text);
  else
    due := pr.amt;
    if pd.amt is not null and rm.amt is not null and pr.amt - pd.amt <> rm.amt then
      return jsonb_build_object('due', null, 'paid', null, 'issues', jsonb_build_array(jsonb_build_object(
        'field', 'remaining', 'level', 'conflict',
        'message', 'المطلوب ناقص المدفوع مش زي الباقي',
        'value', format('المطلوب %s، المدفوع %s، الباقي %s', pr.amt, pd.amt, rm.amt))));
    end if;
    if pd.amt is null and rm.amt is not null and rm.amt > pr.amt then
      return jsonb_build_object('due', null, 'paid', null, 'issues', jsonb_build_array(jsonb_build_object(
        'field', 'remaining', 'level', 'conflict', 'message', 'الباقي أكثر من المطلوب',
        'value', format('المطلوب %s، الباقي %s', pr.amt, rm.amt))));
    end if;
    -- An empty "paid" cell is nothing paid.
    paid := coalesce(pd.amt, pr.amt - rm.amt, 0);
    if paid > due then
      return jsonb_build_object('due', null, 'paid', null, 'issues', jsonb_build_array(jsonb_build_object(
        'field', 'paid', 'level', 'conflict', 'message', 'المدفوع أكثر من المستحق',
        'value', format('المطلوب %s، المدفوع %s', pr.amt, paid))));
    end if;
  end if;
  return jsonb_build_object('due', due::text, 'paid', paid::text, 'issues', issues);
end;
$$;

-- ---------------------------------------------------------------------------
-- One row
-- ---------------------------------------------------------------------------

-- Reads one row and returns {status, parsed, issues}. Issues are {field, level, message, value};
-- level is error, conflict, duplicate or warning, and the worst one is the row's status.
create function public.import_check_row(
  p_job uuid,
  p_row_no integer,
  p_raw jsonb,
  p_fixes jsonb,
  p_mapping jsonb,
  p_raw_hash text
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  issues jsonb := '[]';
  parsed jsonb := '{}';
  v text;
  v_name text := public.import_value(p_raw, p_fixes, p_mapping, 'name');
  v_area text := public.import_value(p_raw, p_fixes, p_mapping, 'area');
  ph record;
  bad text;
  id_norm text;
  id_hash text;
  v_plate text;
  has_policy boolean;
  t_id uuid;
  t_subject text;
  co_id uuid;
  pol_number text;
  pol_key text;
  sd record;
  ed record;
  idt record;
  v_starts date;
  v_expires date;
  money jsonb;
  orig jsonb;
  cur text;
  earlier integer;
  m record;
  lvl text;
begin
  -- The customer.
  if v_name is null or length(v_name) < 2 then
    issues := issues || jsonb_build_object('field', 'name', 'level', 'error', 'message', 'الاسم فاضي', 'value', v_name);
  elsif length(v_name) > 150 then
    issues := issues || jsonb_build_object('field', 'name', 'level', 'error', 'message', 'الاسم طويل كثير', 'value', left(v_name, 40));
  end if;
  parsed := parsed || jsonb_build_object('name', v_name);

  select * into ph from public.import_parse_phones(
    public.import_value(p_raw, p_fixes, p_mapping, 'phone'),
    public.import_value(p_raw, p_fixes, p_mapping, 'phone2'));
  foreach bad in array ph.bad loop
    issues := issues || jsonb_build_object('field', 'phone', 'level', 'error', 'message', 'رقم الموبايل ناقص أو غلط', 'value', bad);
  end loop;
  if cardinality(ph.phones) = 0 and cardinality(ph.bad) = 0 then
    issues := issues || jsonb_build_object('field', 'phone', 'level', 'error', 'message', 'ما في رقم موبايل', 'value', null);
  end if;
  if cardinality(ph.phones) > 5 then
    issues := issues || jsonb_build_object('field', 'phone', 'level', 'warning', 'message', 'أكثر من 5 أرقام: بنحفظ أول 5', 'value', null);
  end if;
  parsed := parsed || jsonb_build_object('phones', to_jsonb(ph.phones[1:5]));

  v := public.import_value(p_raw, p_fixes, p_mapping, 'national_id');
  if v is not null then
    id_norm := public.normalize_identity(v);
    if id_norm is null or length(id_norm) not between 4 and 30 then
      issues := issues || jsonb_build_object('field', 'national_id', 'level', 'error', 'message', 'رقم الهوية مش صحيح', 'value', null);
    else
      id_hash := public.identity_hash(id_norm);
      -- Only the last 4 digits are shown (D-28).
      parsed := parsed || jsonb_build_object('id_last4', right(id_norm, 4));
    end if;
  end if;

  if v_area is not null and length(v_area) > 100 then
    issues := issues || jsonb_build_object('field', 'area', 'level', 'error', 'message', 'المنطقة طويلة كثير', 'value', left(v_area, 40));
  end if;
  v := public.import_value(p_raw, p_fixes, p_mapping, 'address');
  if v is not null and length(v) > 300 then
    issues := issues || jsonb_build_object('field', 'address', 'level', 'error', 'message', 'العنوان طويل كثير', 'value', left(v, 40));
  end if;
  v := public.import_value(p_raw, p_fixes, p_mapping, 'notes');
  if v is not null and length(v) > 1900 then
    issues := issues || jsonb_build_object('field', 'notes', 'level', 'error', 'message', 'الملاحظات طويلة كثير', 'value', left(v, 40));
  end if;
  parsed := parsed || jsonb_build_object('area', v_area);

  -- The vehicle.
  v := public.import_value(p_raw, p_fixes, p_mapping, 'plate');
  if v is not null then
    v_plate := public.normalize_plate(v);
    if v_plate is null or length(v) > 20 then
      issues := issues || jsonb_build_object('field', 'plate', 'level', 'error', 'message', 'رقم السيارة مش مفهوم', 'value', v);
      v_plate := null;
    elsif length(v_plate) not between 5 and 8 then
      issues := issues || jsonb_build_object('field', 'plate', 'level', 'warning', 'message', 'طول رقم السيارة غريب', 'value', v);
    end if;
    parsed := parsed || jsonb_build_object('plate', v);
  end if;
  foreach v in array array['vehicle_make', 'vehicle_model'] loop
    if length(coalesce(public.import_value(p_raw, p_fixes, p_mapping, v), '')) > 60 then
      issues := issues || jsonb_build_object('field', v, 'level', 'error', 'message', 'النص طويل كثير', 'value', null);
    end if;
  end loop;
  v := public.import_value(p_raw, p_fixes, p_mapping, 'vehicle_year');
  if v is not null and (v !~ '^\d{4}$' or v::integer not between 1950 and 2100) then
    issues := issues || jsonb_build_object('field', 'vehicle_year', 'level', 'error', 'message', 'سنة الصنع مش مفهومة', 'value', v);
  end if;

  -- The policy, when the row has any of it.
  has_policy := coalesce(public.import_value(p_raw, p_fixes, p_mapping, 'insurance_type'),
                         public.import_value(p_raw, p_fixes, p_mapping, 'company'),
                         public.import_value(p_raw, p_fixes, p_mapping, 'policy_number'),
                         public.import_value(p_raw, p_fixes, p_mapping, 'starts_on'),
                         public.import_value(p_raw, p_fixes, p_mapping, 'expires_on')) is not null;
  if has_policy then
    v := public.import_value(p_raw, p_fixes, p_mapping, 'insurance_type');
    if v is null then
      issues := issues || jsonb_build_object('field', 'insurance_type', 'level', 'error', 'message', 'نوع التأمين ناقص', 'value', null);
    else
      select t.id, t.subject into t_id, t_subject from public.insurance_types t
      where t.name_norm = public.normalize_ar(v) and t.archived_at is null and t.is_active;
      if t_id is null then
        issues := issues || jsonb_build_object('field', 'insurance_type', 'level', 'error',
          'message', 'نوع التأمين مش موجود بالإعدادات', 'value', v);
      elsif t_subject = 'vehicle' and public.import_value(p_raw, p_fixes, p_mapping, 'plate') is null then
        issues := issues || jsonb_build_object('field', 'plate', 'level', 'error', 'message', 'هالنوع بدّه رقم سيارة', 'value', null);
      elsif t_subject = 'property' then
        issues := issues || jsonb_build_object('field', 'insurance_type', 'level', 'error',
          'message', 'بوالص العقارات بتنضاف من شاشة البوليصة، مش من الاستيراد', 'value', v);
      end if;
    end if;

    v := public.import_value(p_raw, p_fixes, p_mapping, 'company');
    if v is null then
      issues := issues || jsonb_build_object('field', 'company', 'level', 'error', 'message', 'شركة التأمين ناقصة', 'value', null);
    else
      select c.id into co_id from public.insurance_companies c
      where c.name_norm = public.normalize_ar(v) and c.archived_at is null and c.is_active;
      if co_id is null then
        issues := issues || jsonb_build_object('field', 'company', 'level', 'error',
          'message', 'شركة التأمين مش موجودة بالإعدادات', 'value', v);
      end if;
    end if;

    pol_number := public.import_value(p_raw, p_fixes, p_mapping, 'policy_number');
    if pol_number is null then
      issues := issues || jsonb_build_object('field', 'policy_number', 'level', 'error', 'message', 'رقم البوليصة ناقص', 'value', null);
    elsif length(pol_number) > 60 then
      issues := issues || jsonb_build_object('field', 'policy_number', 'level', 'error', 'message', 'رقم البوليصة طويل كثير', 'value', left(pol_number, 20));
      pol_number := null;
    end if;

    select * into sd from public.import_parse_date(public.import_value(p_raw, p_fixes, p_mapping, 'starts_on'));
    select * into ed from public.import_parse_date(public.import_value(p_raw, p_fixes, p_mapping, 'expires_on'));
    select * into idt from public.import_parse_date(public.import_value(p_raw, p_fixes, p_mapping, 'issued_on'));
    if sd.err is not null then
      issues := issues || jsonb_build_object('field', 'starts_on', 'level', 'error', 'message', sd.err,
        'value', public.import_value(p_raw, p_fixes, p_mapping, 'starts_on'));
    end if;
    if ed.err is not null then
      issues := issues || jsonb_build_object('field', 'expires_on', 'level', 'error', 'message', ed.err,
        'value', public.import_value(p_raw, p_fixes, p_mapping, 'expires_on'));
    elsif ed.d is null then
      issues := issues || jsonb_build_object('field', 'expires_on', 'level', 'error', 'message', 'تاريخ الانتهاء ناقص', 'value', null);
    end if;
    if idt.err is not null then
      issues := issues || jsonb_build_object('field', 'issued_on', 'level', 'error', 'message', idt.err,
        'value', public.import_value(p_raw, p_fixes, p_mapping, 'issued_on'));
    end if;
    v_expires := ed.d;
    v_starts := sd.d;
    if v_starts is null and sd.err is null and v_expires is not null then
      v_starts := (v_expires - interval '1 year')::date;
      issues := issues || jsonb_build_object('field', 'starts_on', 'level', 'warning',
        'message', 'تاريخ البداية مش مكتوب: اعتبرناه قبل سنة من الانتهاء', 'value', v_starts::text);
    end if;
    if v_starts is not null and v_expires is not null then
      if v_expires <= v_starts then
        issues := issues || jsonb_build_object('field', 'expires_on', 'level', 'error',
          'message', 'الانتهاء لازم يكون بعد البداية', 'value', v_expires::text);
      elsif v_expires > (v_starts + interval '5 years')::date then
        issues := issues || jsonb_build_object('field', 'expires_on', 'level', 'error',
          'message', 'مدة البوليصة أكثر من 5 سنين', 'value', v_expires::text);
      end if;
    end if;
    if idt.d is not null and v_expires is not null and idt.d > v_expires then
      issues := issues || jsonb_build_object('field', 'issued_on', 'level', 'error',
        'message', 'تاريخ الإصدار بعد الانتهاء', 'value', idt.d::text);
    end if;

    if co_id is not null and pol_number is not null then
      -- The same key the policies table uses for "one live policy per number at a company".
      pol_key := co_id::text || ':' || upper(regexp_replace(pol_number, '[^0-9A-Za-z]', '', 'g'));
      if exists (
        select 1 from public.policies p
        where p.company_id = co_id and p.number_norm = upper(regexp_replace(pol_number, '[^0-9A-Za-z]', '', 'g'))
          and p.status in ('draft', 'active', 'awaiting_renewal') and p.archived_at is null
      ) then
        issues := issues || jsonb_build_object('field', 'policy_number', 'level', 'conflict',
          'message', 'البوليصة موجودة بالنظام بنفس الرقم والشركة', 'value', pol_number);
      end if;
      select min(r.row_no) into earlier from public.import_rows r
      where r.job_id = p_job and r.row_no < p_row_no and r.parsed ->> 'policy_key' = pol_key and r.status <> 'excluded';
      if earlier is not null then
        issues := issues || jsonb_build_object('field', 'policy_number', 'level', 'duplicate',
          'message', format('نفس البوليصة بالصف %s', earlier), 'value', pol_number);
      end if;
    end if;

    parsed := parsed || jsonb_build_object(
      'policy', true,
      'type_id', t_id,
      'company_id', co_id,
      'policy_number', pol_number,
      'policy_key', pol_key,
      'starts_on', v_starts,
      'expires_on', v_expires,
      'issued_on', idt.d
    );
  end if;

  -- The money (section 5): as corrected, and as read from Excel for the reconciliation.
  money := public.import_money(
    public.import_value(p_raw, p_fixes, p_mapping, 'premium'),
    public.import_value(p_raw, p_fixes, p_mapping, 'paid'),
    public.import_value(p_raw, p_fixes, p_mapping, 'remaining'));
  orig := public.import_money(
    public.import_value(p_raw, '{}', p_mapping, 'premium'),
    public.import_value(p_raw, '{}', p_mapping, 'paid'),
    public.import_value(p_raw, '{}', p_mapping, 'remaining'));
  issues := issues || (money -> 'issues');
  cur := public.import_parse_currency(public.import_value(p_raw, p_fixes, p_mapping, 'currency'));
  if cur is null then
    issues := issues || jsonb_build_object('field', 'currency', 'level', 'error', 'message', 'العملة مش معروفة',
      'value', public.import_value(p_raw, p_fixes, p_mapping, 'currency'));
  end if;
  if has_policy and money ->> 'due' is null and jsonb_array_length(money -> 'issues') = 0 then
    issues := issues || jsonb_build_object('field', 'premium', 'level', 'warning',
      'message', 'ما في قسط: البوليصة بتنحفظ بدون ذمة', 'value', null);
  end if;
  parsed := parsed || jsonb_build_object(
    'due', money -> 'due', 'paid', money -> 'paid', 'currency', coalesce(cur, 'ILS'),
    'orig', jsonb_build_object('due', orig -> 'due', 'paid', orig -> 'paid', 'readable', jsonb_array_length(
      (select coalesce(jsonb_agg(i), '[]') from jsonb_array_elements(orig -> 'issues') i where i ->> 'level' = 'error')) = 0)
  );

  -- The same row earlier in the file.
  select min(r.row_no) into earlier from public.import_rows r
  where r.job_id = p_job and r.row_no < p_row_no and r.raw_hash = p_raw_hash;
  if earlier is not null then
    issues := issues || jsonb_build_object('field', null, 'level', 'duplicate',
      'message', format('الصف مكرر (زي الصف %s)', earlier), 'value', null);
  end if;

  -- A customer already in the system: same phone, identity number or car, or the same name
  -- in the same area (maybe).
  select c.id, c.number, c.full_name, 'نفس الموبايل' as reason into m
  from public.customer_phones p join public.customers c on c.id = p.customer_id
  where p.phone = any (ph.phones) and p.archived_at is null and c.archived_at is null
  order by c.created_at limit 1;
  if m.id is null and id_hash is not null then
    select c.id, c.number, c.full_name, 'نفس رقم الهوية' as reason into m
    from public.customer_identities i join public.customers c on c.id = i.customer_id
    where i.number_hash = id_hash and i.archived_at is null and c.archived_at is null
    limit 1;
  end if;
  if m.id is null and v_plate is not null then
    select c.id, c.number, c.full_name, 'السيارة مسجّلة عنده' as reason into m
    from public.vehicles ve join public.customers c on c.id = ve.customer_id
    where ve.plate_norm = v_plate and ve.archived_at is null and c.archived_at is null
    limit 1;
  end if;
  if m.id is null and v_name is not null and v_area is not null then
    select c.id, c.number, c.full_name, 'نفس الاسم والمنطقة' as reason into m
    from public.customers c
    where c.name_norm = public.normalize_ar(v_name) and public.normalize_ar(c.area) = public.normalize_ar(v_area)
      and c.archived_at is null
    limit 1;
  end if;
  if m.id is not null then
    issues := issues || jsonb_build_object('field', null, 'level', 'duplicate',
      'message', format('%s لعميل موجود %s (%s)', m.reason, m.number, m.full_name), 'value', null);
    parsed := parsed || jsonb_build_object('match', jsonb_build_object(
      'customer_id', m.id, 'number', m.number, 'name', m.full_name, 'reason', m.reason));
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

-- Saves a row's check. A decision stays only while it still fits: skip always; new or merge
-- while the row is still a duplicate.
create function public.import_store_check(p_row uuid)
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

-- ---------------------------------------------------------------------------
-- The calls
-- ---------------------------------------------------------------------------

create function public.import_check_access()
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if public.current_staff_id() is null or not public.has_permission('import') or public.staff_role() = 'followup' then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the import permission';
  end if;
end;
$$;

-- Checks the next rows after p_after, in order. Returns {done, last_row, counts?}.
create function public.import_validate(p_job uuid, p_after integer default 0, p_limit integer default 500)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  j public.import_jobs;
  n_rows integer;
  bad_fields text[];
  r record;
  last_row integer := p_after;
  done_rows integer := 0;
  counts jsonb;
begin
  perform public.import_check_access();
  select * into j from public.import_jobs where id = p_job for update;
  if j.id is null then
    raise exception 'not_found' using errcode = 'P0001', detail = 'import not found';
  end if;
  if j.archived_at is not null or j.status not in ('uploading', 'validating', 'review') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('the import is %s', j.status);
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'check 1 to 1000 rows at a time';
  end if;

  if j.status = 'uploading' then
    -- The mapping: known fields, each once, and the name.
    select array_agg(distinct m.value) into bad_fields
    from jsonb_each_text(j.mapping) m
    where m.value <> 'ignore' and not (m.value = any (public.import_fields()));
    if bad_fields is not null then
      raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown fields %s', bad_fields);
    end if;
    if exists (select 1 from jsonb_each_text(j.mapping) m where m.value <> 'ignore' group by m.value having count(*) > 1) then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'a field is matched to two columns';
    end if;
    if not exists (select 1 from jsonb_each_text(j.mapping) m where m.value = 'name') then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the name column is not matched';
    end if;
    -- Every row the browser read is here.
    select count(*) into n_rows from public.import_rows where job_id = p_job;
    if coalesce(j.totals ->> 'rows', '') !~ '^\d+$' or (j.totals ->> 'rows')::integer <> n_rows then
      raise exception 'invalid_input' using errcode = 'P0001',
        detail = format('rows arrived: %s of %s', n_rows, coalesce(j.totals ->> 'rows', '?'));
    end if;
    if n_rows = 0 then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the import has no rows';
    end if;
    update public.import_jobs set status = 'validating' where id = p_job;
  elsif j.status = 'review' then
    if coalesce(p_after, 0) <> 0 then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'checking again starts from the first row';
    end if;
    update public.import_jobs set status = 'validating' where id = p_job;
  end if;

  for r in
    select id, row_no from public.import_rows
    where job_id = p_job and row_no > coalesce(p_after, 0) and status <> 'imported'
    order by row_no
    limit p_limit
  loop
    perform public.import_store_check(r.id);
    last_row := r.row_no;
    done_rows := done_rows + 1;
  end loop;

  if done_rows < p_limit then
    -- The whole file is checked: add up its money as read, before corrections, by currency.
    update public.import_jobs
       set status = 'review',
           sums = (
             select jsonb_build_object(
               'rows', count(*),
               'unreadable_amounts', count(*) filter (where not coalesce((parsed #>> '{orig,readable}')::boolean, true)),
               'by_currency', coalesce((
                 select jsonb_object_agg(c.currency, jsonb_build_object(
                   'due', c.due::text, 'paid', c.paid::text, 'remaining', (c.due - c.paid)::text))
                 from (
                   select x.parsed ->> 'currency' as currency,
                     sum(coalesce((x.parsed #>> '{orig,due}')::numeric, 0))::numeric(14, 2) as due,
                     sum(coalesce((x.parsed #>> '{orig,paid}')::numeric, 0))::numeric(14, 2) as paid
                   from public.import_rows x
                   where x.job_id = p_job and x.parsed #>> '{orig,due}' is not null
                   group by x.parsed ->> 'currency'
                 ) c
               ), '{}')
             )
             from public.import_rows where job_id = p_job
           )
     where id = p_job;
    select jsonb_object_agg(s.status, s.n) into counts
    from (select status, count(*) as n from public.import_rows where job_id = p_job group by status) s;
    return jsonb_build_object('done', true, 'last_row', last_row, 'counts', coalesce(counts, '{}'));
  end if;
  return jsonb_build_object('done', false, 'last_row', last_row);
end;
$$;

-- A correction: {"field": "text"} wins over the Excel cell; {"field": null} goes back to it.
create function public.import_fix_row(p_row uuid, p_fixes jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.import_rows;
  j public.import_jobs;
  f jsonb;
  k text;
  val jsonb;
begin
  perform public.import_check_access();
  select * into r from public.import_rows where id = p_row for update;
  if r.id is null then
    raise exception 'not_found' using errcode = 'P0001', detail = 'row not found';
  end if;
  select * into j from public.import_jobs where id = r.job_id;
  if j.status <> 'review' or j.archived_at is not null or r.status = 'imported' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'rows are corrected while the import is in review';
  end if;
  if p_fixes is null or jsonb_typeof(p_fixes) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'fixes are an object';
  end if;
  f := r.fixes;
  for k, val in select * from jsonb_each(p_fixes) loop
    if not (k = any (public.import_fields())) then
      raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown field %s', k);
    end if;
    if jsonb_typeof(val) = 'null' then
      f := f - k;
    elsif jsonb_typeof(val) = 'string' and length(val #>> '{}') <= 2000 then
      f := f || jsonb_build_object(k, val #>> '{}');
    else
      raise exception 'invalid_input' using errcode = 'P0001', detail = format('%s: a correction is text', k);
    end if;
  end loop;
  update public.import_rows set fixes = f where id = p_row;
  return public.import_store_check(p_row);
end;
$$;

-- A person's decision on a row: 'skip' (leave it out), 'new' or 'merge:<customer id>' (only
-- for a duplicate), or null to take it back.
create function public.import_resolve_row(p_row uuid, p_resolution text)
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
  if p_resolution is not null and p_resolution !~ '^(new|skip|merge:[0-9a-f-]{36})$' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'skip, new or merge:<customer>';
  end if;
  if p_resolution ~ '^(new|merge:)' and r.status <> 'duplicate' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'new or merge is for a duplicate row';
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

revoke execute on function
  public.import_fields(),
  public.import_value(jsonb, jsonb, jsonb, text),
  public.import_parse_date(text),
  public.import_parse_amount(text),
  public.import_parse_currency(text),
  public.import_parse_phones(text, text),
  public.import_money(text, text, text),
  public.import_check_row(uuid, integer, jsonb, jsonb, jsonb, text),
  public.import_store_check(uuid),
  public.import_check_access(),
  public.import_validate(uuid, integer, integer),
  public.import_fix_row(uuid, jsonb),
  public.import_resolve_row(uuid, text)
from public, anon, service_role;

revoke execute on function
  public.import_value(jsonb, jsonb, jsonb, text),
  public.import_parse_date(text),
  public.import_parse_amount(text),
  public.import_parse_currency(text),
  public.import_parse_phones(text, text),
  public.import_money(text, text, text),
  public.import_check_row(uuid, integer, jsonb, jsonb, jsonb, text),
  public.import_store_check(uuid),
  public.import_check_access()
from authenticated;

grant execute on function
  public.import_fields(),
  public.import_validate(uuid, integer, integer),
  public.import_fix_row(uuid, jsonb),
  public.import_resolve_row(uuid, text)
to authenticated;
