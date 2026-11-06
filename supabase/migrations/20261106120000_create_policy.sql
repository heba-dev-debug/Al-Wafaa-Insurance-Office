-- 4.7 A new policy, with its receivable and its paper reference, saved together or not at all
-- (D-15 rule 5). Decisions: D-15 (money numeric, the receivable is the premium), D-29 (paper
-- references), D-36 (the server decides), D-38 (the vehicle or property is pointed at).
--
-- create_policy(p jsonb) → jsonb, the same shape as save_customer (4.2):
--   { ok: true, id, number, receivable_id, receivable_number }
--   { ok: false, code, field?, message }   (message in Arabic, ready to show)
--
-- p: customer_id, type_id, company_id, number, issued_on?, starts_on, expires_on, sum_insured?,
--    premium (text), currency?, notes?, responsible_staff_id?, referral_source_id?,
--    vehicle_id? | new_vehicle {plate, make?, model?, year?},
--    property_id? | new_property {kind, address?, area?},
--    paper_ref? {ledger_id, page, line?, receipt_no?}
--
-- It runs as the database owner because the receivable is A's table and only finance may add one
-- by hand: anyone who may add a policy gets its receivable too, since the premium is owed either
-- way (PLAN-B 4.7: "الذمة بتنعمل لحالها"). So the rights are checked here, one by one, before
-- anything is written: policies (not followup) for the policy; customers for a new vehicle or
-- property; archive for the paper reference. The audit log still records the person (D-17).

create function public.create_policy(p jsonb)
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
      sum_insured, premium, currency, status, referral_source_id, responsible_staff_id, notes
    ) values (
      v_number, v_customer, v_type, v_company, v_vehicle, v_property, v_issued, v_starts, v_expires,
      v_sum, v_premium, v_currency, 'active', nullif(p ->> 'referral_source_id', '')::uuid, v_responsible,
      nullif(btrim(p ->> 'notes'), '')
    )
    returning id, number into v_policy, v_policy_number;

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
          'message', 'في بوليصة سارية بنفس الرقم عند نفس الشركة.');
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

revoke execute on function public.create_policy(jsonb) from public, anon;
grant execute on function public.create_policy(jsonb) to authenticated;
