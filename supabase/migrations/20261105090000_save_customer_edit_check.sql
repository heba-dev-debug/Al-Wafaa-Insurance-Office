-- 4.2 save_customer(): editing checks only what changed for "في عميل مشابه".
-- Found trying the form in the browser: a customer saved with "مش نفس الشخص" was stopped
-- again on every edit by the same phone. Same arguments, results and rights as 20261103180000.

create or replace function public.save_customer(p jsonb, p_confirm_new boolean default false)
returns jsonb
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  cid uuid := nullif(p ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p ->> 'full_name', ''));
  v_email text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  raw_phones jsonb := coalesce(p -> 'phones', '[]'::jsonb);
  phones text[] := '{}';
  labels text[] := '{}';
  item jsonb;
  ph text;
  idn text := nullif(btrim(coalesce(p #>> '{identity,number}', '')), '');
  idt text := coalesce(nullif(p #>> '{identity,type}', ''), 'national_id');
  v_similar jsonb;
  check_phones text[];
  check_name text;
  num text;
  i integer;
begin
  if not (select public.has_permission('customers')) or (select public.staff_role()) = 'followup' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية تضيف أو تعدّل عملاء.');
  end if;

  -- Check every field first, with a message for the box it belongs to.
  if length(v_name) < 2 or length(v_name) > 150 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'full_name',
      'message', 'الاسم لازم يكون بين حرفين و 150 حرف.');
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'email', 'message', 'الإيميل مش صحيح.');
  end if;
  if jsonb_typeof(raw_phones) <> 'array' or jsonb_array_length(raw_phones) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'phones.0',
      'message', 'رقم الموبايل لازم ينكتب، عليه بتوصل تنبيهات واتساب.');
  end if;
  if jsonb_array_length(raw_phones) > 5 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'phones', 'message', 'أقصى إشي 5 أرقام.');
  end if;
  i := 0;
  for item in select * from jsonb_array_elements(raw_phones) loop
    ph := public.normalize_phone(item ->> 'phone');
    if ph is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_phone', 'field', 'phones.' || i,
        'message', 'الرقم مش صحيح. لازم يكون موبايل أو أرضي مع المقدّمة، مثل +970599123456.');
    end if;
    if ph = any (phones) then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'phones.' || i, 'message', 'هاد الرقم مكتوب مرتين.');
    end if;
    phones := phones || ph;
    labels := labels || nullif(left(btrim(coalesce(item ->> 'label', '')), 40), '');
    i := i + 1;
  end loop;
  if idn is not null and (length(public.normalize_identity(idn)) < 4 or length(public.normalize_identity(idn)) > 30) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'identity', 'message', 'رقم الهوية مش صحيح.');
  end if;
  if idt not in ('national_id', 'passport', 'company', 'other') then
    idt := 'other';
  end if;

  -- "في عميل مشابه": the person decides (R-2). When editing, only what changed is checked:
  -- phones not already on this customer, the name if it changed, an identity number if typed.
  -- (Otherwise a match the person already accepted when adding them would stop every edit.)
  if not p_confirm_new then
    if cid is null then
      check_phones := phones;
      check_name := v_name;
    else
      select coalesce(array_agg(x), '{}') into check_phones
      from unnest(phones) as x
      where not exists (
        select 1 from public.customer_phones cp
        where cp.customer_id = cid and cp.archived_at is null and cp.phone = x);
      select case when public.normalize_ar(v_name) is distinct from c.name_norm then v_name end into check_name
      from public.customers c where c.id = cid;
    end if;
    select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_similar
    from public.find_similar_customers(check_name, check_phones, idn, cid) s;
    if jsonb_array_length(v_similar) > 0 then
      return jsonb_build_object('ok', false, 'code', 'duplicate_customer', 'similar', v_similar);
    end if;
  end if;

  if cid is null then
    insert into public.customers (full_name, email, area, address, referral_source_id, notes, whatsapp_consent)
    values (
      v_name, v_email,
      nullif(btrim(coalesce(p ->> 'area', '')), ''),
      nullif(btrim(coalesce(p ->> 'address', '')), ''),
      nullif(p ->> 'referral_source_id', '')::uuid,
      nullif(btrim(coalesce(p ->> 'notes', '')), ''),
      coalesce((p ->> 'whatsapp_consent')::boolean, false)
    )
    returning id, customers.number into cid, num;
  else
    update public.customers set
      full_name = v_name,
      email = v_email,
      area = nullif(btrim(coalesce(p ->> 'area', '')), ''),
      address = nullif(btrim(coalesce(p ->> 'address', '')), ''),
      referral_source_id = nullif(p ->> 'referral_source_id', '')::uuid,
      notes = nullif(btrim(coalesce(p ->> 'notes', '')), ''),
      whatsapp_consent = coalesce((p ->> 'whatsapp_consent')::boolean, false)
    where customers.id = cid and archived_at is null
    returning customers.number into num;
    if num is null then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'هاد العميل مش موجود أو مؤرشف.');
    end if;
    -- Numbers taken off the file are archived (the audit log keeps them), the rest updated.
    update public.customer_phones set archived_at = now(), archive_reason = 'انشال من ملف العميل'
    where customer_id = cid and archived_at is null and not (phone = any (phones));
    update public.customer_phones set is_primary = false
    where customer_id = cid and archived_at is null and is_primary;
  end if;

  for i in 1 .. cardinality(phones) loop
    update public.customer_phones set label = labels[i], is_primary = (i = 1)
    where customer_id = cid and archived_at is null and phone = phones[i];
    if not found then
      insert into public.customer_phones (customer_id, phone, label, is_primary)
      values (cid, phones[i], labels[i], i = 1);
    end if;
  end loop;

  if idn is not null then
    perform public.set_identity(cid, idt, idn);
  end if;

  return jsonb_build_object('ok', true, 'id', cid, 'number', num);
end;
$$;
