-- 4.8 Renewing and cancelling a policy (D-19, D-20).
--
-- A renewal is a new policy pointing back at the old one (renewed_from_id); the old one becomes
-- 'renewed', once only. It goes through create_policy, so the new premium gets its receivable
-- and the new paper reference is saved with it, all or nothing (4.7). create_policy takes
-- p.renewed_from_id now; renew_policy(old, p) fills in the customer and calls it.
--
-- Cancelling needs a reason (kept on the policy and in the audit log). The receivable stays: what
-- is owed after a cancellation is A's to settle in the money screens (a refund or a correction).

create or replace function public.create_policy(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer uuid;
  v_type uuid;
  v_company uuid;
  v_subject text;
  v_vehicle uuid;
  v_property uuid;
  v_number text := nullif(btrim(p ->> 'number'), '');
  v_starts date;
  v_expires date;
  v_issued date;
  v_premium numeric(14, 2);
  v_sum numeric(14, 2);
  v_currency text := coalesce(nullif(p ->> 'currency', ''), 'ILS');
  v_staff uuid := public.current_staff_id();
  v_responsible uuid;
  v_ref jsonb := nullif(p -> 'paper_ref', 'null'::jsonb);
  v_policy uuid;
  v_policy_number text;
  v_type_name text;
  v_rec uuid;
  v_rec_number text;
  v_constraint text;
  v_from uuid;
  v_from_status text;
  v_from_customer uuid;
begin
  -- Who may.
  if v_staff is null or not public.has_permission('policies') or public.staff_role() = 'followup' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية تضيف بوالص.');
  end if;

  -- The customer, type and company exist and are live.
  begin
    v_customer := (p ->> 'customer_id')::uuid;
    v_type := nullif(p ->> 'type_id', '')::uuid;
    v_company := nullif(p ->> 'company_id', '')::uuid;
  exception when invalid_text_representation then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'في اختيار مش صحيح بالنموذج.');
  end;
  if not exists (select 1 from public.customers c where c.id = v_customer and c.archived_at is null) then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'العميل مش موجود أو مؤرشف.');
  end if;

  -- A renewal (D-19): the old policy is the same customer's, live, and not renewed yet. Locked,
  -- so two people renewing it at once can't both pass.
  if nullif(p ->> 'renewed_from_id', '') is not null then
    begin
      v_from := (p ->> 'renewed_from_id')::uuid;
    exception when invalid_text_representation then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'البوليصة القديمة مش موجودة.');
    end;
    select o.status, o.customer_id into v_from_status, v_from_customer
    from public.policies o where o.id = v_from and o.archived_at is null for update;
    if v_from_status is null then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'البوليصة القديمة مش موجودة.');
    elsif v_from_status = 'renewed' then
      return jsonb_build_object('ok', false, 'code', 'already_renewed', 'message', 'هاي البوليصة انجددت قبل هيك.');
    elsif v_from_status not in ('active', 'awaiting_renewal') then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'البوليصة الملغاة أو المسودة ما بتتجدد.');
    elsif v_from_customer <> v_customer then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'التجديد لازم يكون لنفس العميل.');
    end if;
  end if;
  select t.subject, t.name into v_subject, v_type_name
  from public.insurance_types t where t.id = v_type and t.archived_at is null and t.is_active;
  if v_subject is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'type_id', 'message', 'اختاري نوع التأمين.');
  end if;
  if not exists (select 1 from public.insurance_companies co where co.id = v_company and co.archived_at is null and co.is_active) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'company_id', 'message', 'اختاري شركة التأمين.');
  end if;

  -- Number, dates and money.
  if v_number is null or length(v_number) > 60 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'number', 'message', 'رقم البوليصة لازم ينكتب.');
  end if;
  begin
    v_starts := nullif(p ->> 'starts_on', '')::date;
    v_expires := nullif(p ->> 'expires_on', '')::date;
    v_issued := nullif(p ->> 'issued_on', '')::date;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'starts_on', 'message', 'التاريخ مش مفهوم.');
  end;
  if v_starts is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'starts_on', 'message', 'تاريخ البداية لازم ينكتب.');
  end if;
  if v_expires is null or v_expires <= v_starts then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'expires_on', 'message', 'تاريخ الانتهاء لازم يكون بعد البداية.');
  end if;
  if v_issued is not null and v_issued > v_expires then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'issued_on', 'message', 'تاريخ الإصدار بعد الانتهاء؟');
  end if;
  if v_currency not in ('ILS', 'JOD', 'USD') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'currency', 'message', 'العملة مش معروفة.');
  end if;
  -- Amounts arrive as text ("1250.50") and are read as numeric, never through a float (D-15).
  if coalesce(p ->> 'premium', '') !~ '^\d{1,12}(\.\d{1,2})?$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'premium', 'message', 'القسط لازم ينكتب، رقم موجب.');
  end if;
  v_premium := (p ->> 'premium')::numeric(14, 2);
  if nullif(p ->> 'sum_insured', '') is not null then
    if (p ->> 'sum_insured') !~ '^\d{1,12}(\.\d{1,2})?$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'sum_insured', 'message', 'قيمة التأمين لازم تكون رقم.');
    end if;
    v_sum := (p ->> 'sum_insured')::numeric(14, 2);
  end if;
  if length(coalesce(p ->> 'notes', '')) > 2000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'notes', 'message', 'الملاحظات طويلة كثير.');
  end if;

  -- Who follows it: the person chosen, or whoever adds it.
  v_responsible := coalesce(nullif(p ->> 'responsible_staff_id', '')::uuid, v_staff);
  if not exists (select 1 from public.staff s where s.id = v_responsible and s.is_active) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'responsible_staff_id', 'message', 'الموظف المسؤول مش موجود.');
  end if;

  -- The paper reference: archive rights, and a page number.
  if v_ref is not null then
    if not public.has_permission('archive') then
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'field', 'paper_ref', 'message', 'ما عندك صلاحية الأرشيف للمرجع الورقي.');
    end if;
    if coalesce(v_ref ->> 'page', '') !~ '^\d{1,5}$' or (v_ref ->> 'page')::int not between 1 and 10000 then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'paper_ref.page', 'message', 'رقم الصفحة لازم ينكتب مع المرجع الورقي.');
    end if;
    if nullif(v_ref ->> 'line', '') is not null and (v_ref ->> 'line') !~ '^\d{1,4}$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'paper_ref.line', 'message', 'رقم السطر لازم يكون رقم.');
    end if;
  end if;

  -- Everything that writes: one block, so a failure anywhere undoes all of it.
  begin
    -- The vehicle or property: chosen, or added here (customers rights).
    if v_subject = 'vehicle' then
      if nullif(p ->> 'vehicle_id', '') is not null then
        v_vehicle := (p ->> 'vehicle_id')::uuid;
      elsif p -> 'new_vehicle' is not null and jsonb_typeof(p -> 'new_vehicle') = 'object' then
        if not public.has_permission('customers') then
          return jsonb_build_object('ok', false, 'code', 'forbidden', 'field', 'vehicle', 'message', 'ما عندك صلاحية تضيف مركبة.');
        end if;
        if public.normalize_plate(p -> 'new_vehicle' ->> 'plate') is null then
          return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle.plate', 'message', 'رقم اللوحة لازم ينكتب.');
        end if;
        insert into public.vehicles (customer_id, plate, make, model, year)
        values (
          v_customer,
          btrim(p -> 'new_vehicle' ->> 'plate'),
          nullif(btrim(p -> 'new_vehicle' ->> 'make'), ''),
          nullif(btrim(p -> 'new_vehicle' ->> 'model'), ''),
          nullif(p -> 'new_vehicle' ->> 'year', '')::int
        )
        returning id into v_vehicle;
      else
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle', 'message', 'اختاري المركبة أو ضيفي وحدة.');
      end if;
      if not exists (select 1 from public.vehicles v where v.id = v_vehicle and v.customer_id = v_customer and v.archived_at is null) then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle', 'message', 'المركبة مش لهاد العميل.');
      end if;
    elsif v_subject = 'property' then
      if nullif(p ->> 'property_id', '') is not null then
        v_property := (p ->> 'property_id')::uuid;
      elsif p -> 'new_property' is not null and jsonb_typeof(p -> 'new_property') = 'object' then
        if not public.has_permission('customers') then
          return jsonb_build_object('ok', false, 'code', 'forbidden', 'field', 'property', 'message', 'ما عندك صلاحية تضيف عقار.');
        end if;
        if length(btrim(coalesce(p -> 'new_property' ->> 'address', '') || coalesce(p -> 'new_property' ->> 'area', ''))) = 0 then
          return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'property.address', 'message', 'عنوان العقار أو منطقته لازم ينكتب.');
        end if;
        insert into public.properties (customer_id, kind, address, area)
        values (
          v_customer,
          coalesce(nullif(p -> 'new_property' ->> 'kind', ''), 'other'),
          nullif(btrim(p -> 'new_property' ->> 'address'), ''),
          nullif(btrim(p -> 'new_property' ->> 'area'), '')
        )
        returning id into v_property;
      else
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'property', 'message', 'اختاري العقار أو ضيفي واحد.');
      end if;
      if not exists (select 1 from public.properties x where x.id = v_property and x.customer_id = v_customer and x.archived_at is null) then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'property', 'message', 'العقار مش لهاد العميل.');
      end if;
    end if;

    insert into public.policies (
      number, customer_id, type_id, company_id, vehicle_id, property_id, issued_on, starts_on, expires_on,
      sum_insured, premium, currency, status, referral_source_id, responsible_staff_id, notes, renewed_from_id
    ) values (
      v_number, v_customer, v_type, v_company, v_vehicle, v_property, v_issued, v_starts, v_expires,
      v_sum, v_premium, v_currency, 'active', nullif(p ->> 'referral_source_id', '')::uuid, v_responsible,
      nullif(btrim(p ->> 'notes'), ''), v_from
    )
    returning id, number into v_policy, v_policy_number;

    -- The old one is now renewed: final, and its reminders stop (they come with 1.9 and 6.1).
    if v_from is not null then
      update public.policies set status = 'renewed' where id = v_from;
    end if;

    -- The receivable is the premium, due from the start date (a premium of 0 owes nothing).
    if v_premium > 0 then
      insert into public.receivables (customer_id, policy_id, description, amount, currency, due_on, responsible_staff_id)
      values (v_customer, v_policy, format('قسط بوليصة %s رقم %s', v_type_name, v_policy_number), v_premium, v_currency,
              v_starts, v_responsible)
      returning id, number into v_rec, v_rec_number;
    end if;

    if v_ref is not null then
      insert into public.paper_refs (ledger_id, page, line, receipt_no, entry_date, policy_id)
      values (
        (v_ref ->> 'ledger_id')::uuid,
        (v_ref ->> 'page')::int,
        nullif(v_ref ->> 'line', '')::int,
        nullif(v_ref ->> 'receipt_no', ''),
        coalesce(v_issued, public.today_hebron()),
        v_policy
      );
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'policies_live_number_key' then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'number',
          'message', case when v_from is not null then 'رقم البوليصة الجديدة لازم يختلف عن القديمة عند نفس الشركة.'
                          else 'في بوليصة سارية بنفس الرقم عند نفس الشركة.' end);
      elsif v_constraint = 'policies_renewed_once' then
        return jsonb_build_object('ok', false, 'code', 'already_renewed', 'message', 'هاي البوليصة انجددت قبل هيك.');
      elsif v_constraint = 'vehicles_plate_key' then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle.plate',
          'message', 'هاي اللوحة مسجلة على مركبة ثانية.');
      end if;
      raise;
    when raise_exception then
      if sqlerrm = 'duplicate_receipt' then
        return jsonb_build_object('ok', false, 'code', 'duplicate_receipt', 'field', 'paper_ref.receipt_no',
          'message', 'رقم السند هاد مستعمل بنفس الدفتر.');
      elsif sqlerrm = 'invalid_input' then
        get stacked diagnostics v_constraint = pg_exception_detail;
        return jsonb_build_object('ok', false, 'code', 'invalid_input',
          'field', case when v_constraint like 'ledger%' then 'paper_ref.ledger_id' end,
          'message', case when v_constraint like 'ledger%' then 'الدفتر مش موجود أو مؤرشف.' else 'ما انحفظت البوليصة: ' || v_constraint end);
      end if;
      raise;
    when check_violation then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'في قيمة مش مقبولة بالنموذج.');
    when invalid_text_representation then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'في رقم أو اختيار مش مفهوم بالنموذج.');
  end;

  return jsonb_build_object('ok', true, 'id', v_policy, 'number', v_policy_number,
    'receivable_id', v_rec, 'receivable_number', v_rec_number);
end;
$$;


-- A renewal: the same customer as the old policy, the rest from the form.
create function public.renew_policy(p_old uuid, p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer uuid;
begin
  select o.customer_id into v_customer from public.policies o where o.id = p_old and o.archived_at is null;
  if v_customer is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'البوليصة القديمة مش موجودة.');
  end if;
  return public.create_policy(
    coalesce(p, '{}'::jsonb) || jsonb_build_object('customer_id', v_customer, 'renewed_from_id', p_old)
  );
end;
$$;

-- Cancel with a reason. Runs as the caller, so RLS decides (policies, not followup).
create function public.cancel_policy(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  if public.current_staff_id() is null or not public.has_permission('policies') or public.staff_role() = 'followup' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية تلغي بوالص.');
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'reason', 'message', 'سبب الإلغاء لازم ينكتب.');
  end if;
  if length(p_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'reason', 'message', 'السبب طويل كثير.');
  end if;
  select status into v_status from public.policies where id = p_id and archived_at is null for update;
  if v_status is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'البوليصة مش موجودة.');
  elsif v_status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'هاي البوليصة ملغاة من قبل.');
  elsif v_status = 'renewed' then
    return jsonb_build_object('ok', false, 'code', 'already_renewed', 'message', 'البوليصة المجددة ما بتتلغى. ألغي الجديدة إذا لازم.');
  end if;
  perform set_config('app.reason', btrim(p_reason), true);
  update public.policies set status = 'cancelled', cancel_reason = btrim(p_reason) where id = p_id;
  perform set_config('app.reason', '', true);
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

revoke execute on function public.renew_policy(uuid, jsonb), public.cancel_policy(uuid, text) from public, anon;
grant execute on function public.renew_policy(uuid, jsonb), public.cancel_policy(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Everything the policy page shows (4.8), in one call. Runs as the caller, so RLS decides:
-- without finance the money is null (never a 0 that looks paid, D-24); without archive or
-- followup there is no paper reference. Amounts as text (D-15).
-- ---------------------------------------------------------------------------

create function public.policy_detail(p_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with recursive p as (
    select * from public.policies_with_state where id = p_id and archived_at is null
  ),
  -- The renewal chain: the older ones this came from, and the newer ones that came from it.
  older as (
    select o.id, o.renewed_from_id, 1 as depth from public.policies o join p on o.id = p.renewed_from_id
    union all
    select o.id, o.renewed_from_id, older.depth + 1 from public.policies o join older on o.id = older.renewed_from_id
    where older.depth < 50
  ),
  newer as (
    select n.id, 1 as depth from public.policies n join p on n.renewed_from_id = p.id
    union all
    select n.id, newer.depth + 1 from public.policies n join newer on n.renewed_from_id = newer.id
    where newer.depth < 50
  ),
  chain as (
    select c.id, c.number, c.starts_on, c.expires_on, c.premium, c.currency, c.status, c.updated_at,
           (c.id = p_id) as is_this
    from public.policies c
    where c.id = p_id or c.id in (select id from older) or c.id in (select id from newer)
  ),
  money as (
    select b.currency, sum(b.amount) as due, sum(b.paid) as paid, sum(b.remaining) as remaining,
           (select count(distinct a.payment_id) from public.payment_allocations a
            join public.receivables r on r.id = a.receivable_id
            where r.policy_id = p_id and r.archived_at is null
              and not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id)) as payments
    from public.receivable_balances b
    where b.policy_id = p_id and b.archived_at is null
    group by b.currency
  )
  select jsonb_build_object(
    'id', p.id,
    'number', p.number,
    'state', p.state,
    'status', p.status,
    'days_left', p.days_left,
    'issued_on', p.issued_on,
    'starts_on', p.starts_on,
    'expires_on', p.expires_on,
    'sum_insured', p.sum_insured::text,
    'premium', p.premium::text,
    'currency', p.currency,
    'cancel_reason', p.cancel_reason,
    'notes', p.notes,
    'created_at', p.created_at,
    'created_by', public.staff_name(p.created_by),
    'responsible', public.staff_name(p.responsible_staff_id),
    'customer', (select jsonb_build_object('id', c.id, 'number', c.number, 'name', c.full_name)
                 from public.customers c where c.id = p.customer_id),
    'type', (select jsonb_build_object('id', t.id, 'name', t.name, 'subject', t.subject)
             from public.insurance_types t where t.id = p.type_id),
    'company', (select jsonb_build_object('id', co.id, 'name', co.name)
                from public.insurance_companies co where co.id = p.company_id),
    'vehicle', (select jsonb_build_object('id', v.id, 'plate', v.plate, 'make', v.make, 'model', v.model, 'year', v.year)
                from public.vehicles v where v.id = p.vehicle_id),
    'property', (select jsonb_build_object('id', x.id, 'kind', x.kind, 'address', x.address, 'area', x.area)
                 from public.properties x where x.id = p.property_id),
    'money', case when (select public.has_permission('finance')) then
      coalesce((select jsonb_agg(jsonb_build_object(
          'currency', m.currency, 'due', m.due::numeric(14, 2)::text, 'paid', m.paid::numeric(14, 2)::text,
          'remaining', m.remaining::numeric(14, 2)::text, 'payments', m.payments))
        from money m), '[]'::jsonb)
    end,
    'paper_refs', coalesce((select jsonb_agg(jsonb_build_object(
          'ledger_number', l.number, 'ledger_label', l.label, 'page', r.page, 'line', r.line, 'receipt_no', r.receipt_no)
          order by r.created_at)
        from public.paper_refs r join public.ledgers l on l.id = r.ledger_id
        where r.policy_id = p_id and r.archived_at is null), '[]'::jsonb),
    'chain', (select jsonb_agg(jsonb_build_object(
          'id', ch.id, 'number', ch.number, 'starts_on', ch.starts_on, 'expires_on', ch.expires_on,
          'premium', ch.premium::text, 'currency', ch.currency, 'status', ch.status, 'is_this', ch.is_this)
          order by ch.starts_on desc)
        from chain ch)
  )
  from p
$$;

revoke execute on function public.policy_detail(uuid) from public, anon;
grant execute on function public.policy_detail(uuid) to authenticated;
