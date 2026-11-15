-- 8.1 The office's receivables ledger ("كشف الذمم"), as it is: one sheet, a row per customer,
-- the name cell holding the name with receipt and page numbers, phones and short notes after it,
-- one amount (what is owed), the last insurance date, and many columns of older dates and notes.
-- What changes for every import (DATA-IMPORT.md 2):
--   * the name is what comes before the first number, sign or note word; the rest of the cell
--     goes to the customer's notes, and any phone in it to the customer's phones;
--   * no phone is a warning, not an error: the customer is kept without one;
--   * a phone cell that holds no phone at all (a date, a relative's name) goes to the notes;
--   * several columns can go to the notes, each as "header: value", Excel date numbers as dates;
--   * a new field, due_on (تاريخ الذمة): the receivable's date when the row has no policy;
--   * the same name earlier in the file is a warning (merge them after the import, 4.4).
-- Nothing in the money changes: the amount is still a receivable, never rounded or guessed.

create index import_rows_job_name_idx on public.import_rows (job_id, (parsed ->> 'name_norm'));

create or replace function public.import_fields()
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select array[
    'name', 'phone', 'phone2', 'national_id', 'area', 'address', 'notes',
    'plate', 'vehicle_make', 'vehicle_model', 'vehicle_year',
    'insurance_type', 'company', 'policy_number', 'issued_on', 'starts_on', 'expires_on',
    'premium', 'paid', 'remaining', 'currency', 'due_on'
  ]
$$;

-- "محمد احمد عليات 1596ص4+0599… واصل كاش" → name "محمد احمد عليات", rest "1596ص4+0599… واصل كاش".
-- The name ends at the first digit or sign, at "ص" before a page number, or at a word that starts
-- a note. A cell that starts with a number keeps it all as the name (a person then fixes it).
create function public.import_split_name(p text, out name text, out rest text)
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  s text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
  i integer;
begin
  if s = '' then
    return;
  end if;
  i := regexp_instr(s,
    '[0-9٠-٩+/\\()،,:;*=_#]|(^| )ص ?[0-9٠-٩]|(^| )(واصل|معي|مع|حول|يبقى|باقي|الباقي|دفتر|الدفتر|خصمت|خصم|شيك|كاش|فيزا|محامي|المحامي)( |$)');
  if i = 0 then
    name := s;
    return;
  end if;
  name := btrim(left(s, i - 1), ' -.');
  if length(name) < 2 then
    name := s;
    return;
  end if;
  rest := nullif(btrim(substr(s, i)), '');
end;
$$;

-- The row's name: a person's correction as written, else the name part of the cell.
create function public.import_name(p_raw jsonb, p_fixes jsonb, p_mapping jsonb)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when p_fixes ? 'name' then public.import_value(p_raw, p_fixes, p_mapping, 'name')
    else (public.import_split_name(public.import_value(p_raw, '{}', p_mapping, 'name'))).name
  end
$$;

-- Is this meant to be a phone? It starts with 0 or + and a digit, or has six digits or more in a
-- row (spaces and dashes aside). An Excel date number has five; a written date has slashes.
create function public.import_looks_phone(p text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select regexp_replace(translate(btrim(coalesce(p, '')), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '[\s\-]', '', 'g') ~ '^[0+][0-9]|[0-9]{6,}'
$$;

-- A value for the notes: an Excel date number (2000 to 2035) as dd/mm/yyyy, anything else as written.
create function public.import_note_value(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when btrim(p) ~ '^\d{5}(\.\d+)?$' and floor(btrim(p)::numeric) between 36526 and 49674
      then to_char(date '1899-12-30' + floor(btrim(p)::numeric)::integer, 'DD/MM/YYYY')
    else btrim(p)
  end
$$;

-- The phones written anywhere inside a text ("…ص4+0599111222 ابو يوسف"), normalized.
create function public.import_find_phones(p text)
returns text[]
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  found text[] := '{}';
  m text[];
  n text;
begin
  for m in select regexp_matches(coalesce(p, ''), '((?:\+|00)9[0-9]{10,12}|[0-9٠-٩]{9,10})', 'g') loop
    n := public.normalize_phone(m[1]);
    if n is not null and not (n = any (found)) then
      found := found || n;
    end if;
  end loop;
  return found;
end;
$$;

-- The row's phones: the phone cells, plus any phone written inside the name cell (old ledgers).
-- bad: parts meant as a phone that aren't one (an error); other: what isn't a phone list at all.
-- A phone cell holding a written date, an Excel date number or words (a relative, a remark) isn't
-- a list of phones: any phone in it is taken, and the whole cell goes to the notes as written.
create function public.import_row_phones(
  p_raw jsonb, p_fixes jsonb, p_mapping jsonb,
  out phones text[], out bad text[], out other text[]
)
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  cell text;
  ph record;
  part text;
  n text;
begin
  phones := '{}';
  bad := '{}';
  other := '{}';
  foreach cell in array array[
    public.import_value(p_raw, p_fixes, p_mapping, 'phone'),
    public.import_value(p_raw, p_fixes, p_mapping, 'phone2')
  ] loop
    continue when cell is null;
    if cell ~ '[0-9٠-٩]{1,2}\s*/\s*[0-9٠-٩]{1,2}\s*/\s*[0-9٠-٩]{2,4}' or cell ~ '^\d{5}(\.\d+)?$' or cell ~ '[ء-ي]{2}' then
      foreach n in array public.import_find_phones(cell) loop
        if not (n = any (phones)) then
          phones := phones || n;
        end if;
      end loop;
      other := other || cell;
      continue;
    end if;
    select * into ph from public.import_parse_phones(cell, null);
    foreach n in array ph.phones loop
      if not (n = any (phones)) then
        phones := phones || n;
      end if;
    end loop;
    foreach part in array ph.bad loop
      if public.import_looks_phone(part) then
        bad := bad || part;
      else
        other := other || part;
      end if;
    end loop;
  end loop;
  if not (p_fixes ? 'name') and not (p_fixes ? 'phone') then
    foreach n in array public.import_find_phones(public.import_value(p_raw, '{}', p_mapping, 'name')) loop
      if not (n = any (phones)) then
        phones := phones || n;
      end if;
    end loop;
  end if;
end;
$$;

-- The customer's notes from the row: a person's correction as written; else what came after the
-- name in its cell, what the phone cells held that isn't a phone, the debt date's column, and
-- every column matched to the notes. Named columns as "header: value", one a line; the
-- unnamed ones (old dates, mostly) on one line.
create function public.import_notes(p_raw jsonb, p_fixes jsonb, p_mapping jsonb)
returns text
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  parts text[] := '{}';
  loose text[] := '{}';
  ph record;
  v text;
  k record;
begin
  if p_fixes ? 'notes' then
    return public.import_value(p_raw, p_fixes, p_mapping, 'notes');
  end if;
  v := (public.import_split_name(public.import_value(p_raw, '{}', p_mapping, 'name'))).rest;
  if v is not null then
    parts := parts || v;
  end if;
  select * into ph from public.import_row_phones(p_raw, '{}', p_mapping);
  foreach v in array ph.other loop
    parts := parts || public.import_note_value(v);
  end loop;
  for k in
    select m.key, btrim(p_raw ->> m.key) as val
    from jsonb_each_text(p_mapping) m
    where m.value in ('notes', 'due_on') and nullif(btrim(p_raw ->> m.key), '') is not null
    order by m.key ~ '^عمود [0-9]+$', length(m.key), m.key
  loop
    if k.key ~ '^عمود [0-9]+$' then
      loose := loose || public.import_note_value(k.val);
    else
      parts := parts || (k.key || ': ' || public.import_note_value(k.val));
    end if;
  end loop;
  if cardinality(loose) > 0 then
    parts := parts || array_to_string(loose, ' · ');
  end if;
  return nullif(array_to_string(parts, E'\n'), '');
end;
$$;

create or replace function public.import_check_row(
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
  v_name text := public.import_name(p_raw, p_fixes, p_mapping);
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
  dd record;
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

  select * into ph from public.import_row_phones(p_raw, p_fixes, p_mapping);
  foreach bad in array ph.bad loop
    issues := issues || jsonb_build_object('field', 'phone', 'level', 'error', 'message', 'رقم الموبايل ناقص أو غلط', 'value', bad);
  end loop;
  -- Old ledgers wrote other things in the phone column (a date, a relative's name): kept in the notes.
  foreach bad in array ph.other loop
    issues := issues || jsonb_build_object('field', 'phone', 'level', 'warning', 'message', 'مش رقم موبايل: انحفظ بالملاحظات', 'value', bad);
  end loop;
  -- Most old ledger rows have no phone: the customer is kept without one, and staff add it later.
  if cardinality(ph.phones) = 0 and cardinality(ph.bad) = 0 then
    issues := issues || jsonb_build_object('field', 'phone', 'level', 'warning', 'message', 'ما في رقم موبايل: العميل بينحفظ بدون رقم', 'value', null);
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
  v := public.import_notes(p_raw, p_fixes, p_mapping);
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

  -- The debt's date (an old ledger's "insurance date"): the receivable's date when there's no policy.
  v := public.import_value(p_raw, p_fixes, p_mapping, 'due_on');
  if v is not null then
    select * into dd from public.import_parse_date(v);
    if dd.err is not null or dd.d is null then
      issues := issues || jsonb_build_object('field', 'due_on', 'level', 'warning',
        'message', 'تاريخ الذمة مش مفهوم: بنستعمل تاريخ الرصيد', 'value', v);
    elsif dd.d < date '2000-01-01' or dd.d > public.today_hebron() + 366 then
      issues := issues || jsonb_build_object('field', 'due_on', 'level', 'warning',
        'message', 'تاريخ الذمة غريب: بنستعمل تاريخ الرصيد', 'value', dd.d::text);
    else
      parsed := parsed || jsonb_build_object('due_on', dd.d);
    end if;
  end if;

  -- The same name earlier in the file: maybe the same person on another ledger page.
  if v_name is not null then
    parsed := parsed || jsonb_build_object('name_norm', public.normalize_ar(v_name));
    select min(r.row_no) into earlier from public.import_rows r
    where r.job_id = p_job and r.row_no < p_row_no and r.parsed ->> 'name_norm' = public.normalize_ar(v_name)
      and r.status <> 'excluded';
    if earlier is not null then
      issues := issues || jsonb_build_object('field', 'name', 'level', 'warning',
        'message', format('نفس الاسم بالصف %s: إذا نفس الشخص، ادمجيهم بعد الاستيراد', earlier), 'value', v_name);
    end if;
  end if;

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

create or replace function public.import_validate(p_job uuid, p_after integer default 0, p_limit integer default 500)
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
    -- The mapping: known fields, each once (the notes may take several columns), and the name.
    select array_agg(distinct m.value) into bad_fields
    from jsonb_each_text(j.mapping) m
    where m.value <> 'ignore' and not (m.value = any (public.import_fields()));
    if bad_fields is not null then
      raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown fields %s', bad_fields);
    end if;
    if exists (select 1 from jsonb_each_text(j.mapping) m where m.value not in ('ignore', 'notes') group by m.value having count(*) > 1) then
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

-- One row's records. Raises on anything wrong; the caller undoes the row.
create or replace function public.import_commit_one(p_row uuid)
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
  v_notes text;
begin
  select * into r from public.import_rows where id = p_row;
  select * into j from public.import_jobs where id = r.job_id;
  p := r.parsed;
  v_notes := public.import_notes(r.raw, r.fixes, j.mapping);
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
        v_notes
      )
      returning id into cust;
      new_cust := true;
    elsif v_notes is not null then
      -- Another row of this file for the same person: its notes are added, nothing is lost.
      update public.customers set notes = left(concat_ws(E'\n', notes, v_notes), 2000) where id = cust;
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
    on_day := least(coalesce((p ->> 'starts_on')::date, (p ->> 'due_on')::date, j.balance_date), j.balance_date);
    insert into public.receivables (customer_id, policy_id, description, amount, currency, due_on, responsible_staff_id, notes, import_row_id)
    values (
      cust, pol,
      case when pol is not null then left(format('قسط بوليصة %s رقم %s', t_name, p ->> 'policy_number'), 300)
           else 'رصيد منقول من Excel' end,
      due, p ->> 'currency', coalesce((p ->> 'starts_on')::date, (p ->> 'due_on')::date, j.balance_date), me,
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

revoke execute on function
  public.import_split_name(text),
  public.import_name(jsonb, jsonb, jsonb),
  public.import_looks_phone(text),
  public.import_note_value(text),
  public.import_find_phones(text),
  public.import_row_phones(jsonb, jsonb, jsonb),
  public.import_notes(jsonb, jsonb, jsonb)
from public, anon, authenticated, service_role;
