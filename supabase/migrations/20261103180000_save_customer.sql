-- 4.2 Adding and editing a customer, with "في عميل مشابه" before saving (R-2).
-- Decisions: D-13 (phones with the country code), D-22 (WhatsApp consent), D-28 (identity), D-36
-- (the server decides). Both functions run as the caller, so RLS still decides who may.

-- ---------------------------------------------------------------------------
-- Similar customers: same identity number, same phone, or a close name
-- ---------------------------------------------------------------------------

create function public.find_similar_customers(
  p_name text default null,
  p_phones text[] default '{}',
  p_identity text default null,
  p_exclude uuid default null
)
returns table (id uuid, number text, full_name text, area text, phone text, reason text, score real)
language sql stable security invoker
set search_path = ''
as $$
  with name_q as (select public.normalize_ar(p_name) as n),
  phones_q as (
    select distinct public.normalize_phone(x) as phone from unnest(coalesce(p_phones, '{}')) as x
    where public.normalize_phone(x) is not null
  ),
  hits as (
    -- 1. The identity number (by hash; followup gets nothing here, see find_customers_by_identity).
    select f.id, 'identity'::text as reason, 1.0::real as score, 0 as rank
    from public.find_customers_by_identity(p_identity) as f(id)
    where p_identity is not null and length(btrim(p_identity)) >= 4
    union all
    -- 2. The same phone.
    select p.customer_id, 'phone', 1.0, 1
    from public.customer_phones p join phones_q q on q.phone = p.phone
    where p.archived_at is null
    union all
    -- 3. A name at least 60% alike (pg_trgm), e.g. «محمد عوده» and «محمد عودة».
    select c.id, 'name', extensions.similarity(c.name_norm, nq.n), 2
    from public.customers c, name_q nq
    where nq.n is not null and length(nq.n) >= 5
      and c.archived_at is null
      and c.name_norm operator(extensions.%) nq.n
      and extensions.similarity(c.name_norm, nq.n) >= 0.6
  ),
  best as (
    select distinct on (h.id) h.id, h.reason, h.score, h.rank
    from hits h
    where p_exclude is null or h.id <> p_exclude
    order by h.id, h.rank, h.score desc
  )
  select c.id, c.number, c.full_name, c.area,
         (select p.phone from public.customer_phones p
          where p.customer_id = c.id and p.archived_at is null
          order by p.is_primary desc, p.created_at limit 1),
         b.reason, b.score
  from best b
  join public.customers c on c.id = b.id and c.archived_at is null
  order by b.rank, b.score desc, c.number
  limit 5
$$;

-- ---------------------------------------------------------------------------
-- Save: one call, all or nothing (the customer, the phones, the identity number)
-- ---------------------------------------------------------------------------
--
-- p: { id?, full_name, email?, area?, address?, referral_source_id?, notes?, whatsapp_consent,
--      phones: [{ phone, label? }] (the first is the main one), identity?: { type, number } }
-- Returns
--   { ok: true, id, number }
--   { ok: false, code: 'invalid_input', field, message }            (message in Arabic)
--   { ok: false, code: 'duplicate_customer', similar: [...] }      (unless p_confirm_new)
--   { ok: false, code: 'forbidden' | 'not_found', message }

create function public.save_customer(p jsonb, p_confirm_new boolean default false)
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

  -- "في عميل مشابه": the person decides (R-2).
  if not p_confirm_new then
    select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_similar
    from public.find_similar_customers(v_name, phones, idn, cid) s;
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

revoke execute on function public.find_similar_customers(text, text[], text, uuid) from public, anon;
revoke execute on function public.save_customer(jsonb, boolean) from public, anon;
grant execute on function public.find_similar_customers(text, text[], text, uuid) to authenticated, service_role;
grant execute on function public.save_customer(jsonb, boolean) to authenticated, service_role;
