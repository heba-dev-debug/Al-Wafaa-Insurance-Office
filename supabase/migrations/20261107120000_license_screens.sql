-- 4.9 The license screens: the list with its numbers, adding, renewing and cancelling, and one
-- license's page. Decisions: D-19 (a renewal is a new record, once), D-20 (state from the date),
-- D-28 (the number encrypted, only the last 4 shown), D-38 (the vehicle is pointed at).
-- The system reminds and follows up; it doesn't renew licenses officially (R-5).

-- ---------------------------------------------------------------------------
-- «مجددة» is checked when the transaction ends
-- ---------------------------------------------------------------------------
-- A vehicle has one live license (vehicle_licenses_one_live). To renew, the old one has to stop
-- being live before the new one is added, but «مجددة» needs the new one to exist. So the check
-- moves to a deferred trigger: at commit, every license marked renewed must have its new license.

create or replace function public.check_license()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
  v_kind text;
  is_vehicle boolean := tg_table_name = 'vehicle_licenses';
  n jsonb := to_jsonb(new);
begin
  if is_vehicle then
    select v.customer_id into v_owner from public.vehicles v where v.id = (n ->> 'vehicle_id')::uuid;
    if v_owner is distinct from new.customer_id then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the vehicle belongs to another customer';
    end if;
    if n ->> 'policy_id' is not null then
      if not exists (
        select 1 from public.policies p
        where p.id = (n ->> 'policy_id')::uuid and p.customer_id = new.customer_id
          and p.vehicle_id = (n ->> 'vehicle_id')::uuid
      ) then
        raise exception 'invalid_input' using errcode = 'P0001', detail = 'the policy is for another customer or vehicle';
      end if;
    end if;
  else
    select t.kind into v_kind from public.license_types t where t.id = (n ->> 'type_id')::uuid;
    if v_kind is distinct from 'personal' then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'this license type is not a personal license';
    end if;
  end if;

  -- Renewed and cancelled are final.
  if tg_op = 'UPDATE' and old.status in ('renewed', 'cancelled') and new.status is distinct from old.status then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('a %s license stays %s', old.status, old.status);
  end if;
  return new;
end;
$$;

-- "مجددة" only with the new license pointing back (D-19), checked at commit.
create function public.check_license_renewed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'renewed' and (
       tg_table_name = 'vehicle_licenses'
         and not exists (select 1 from public.vehicle_licenses x where x.renewed_from_id = new.id)
       or tg_table_name = 'personal_licenses'
         and not exists (select 1 from public.personal_licenses x where x.renewed_from_id = new.id)
     ) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a license is renewed only by adding its new license';
  end if;
  return null;
end;
$$;

create constraint trigger check_license_renewed after insert or update on public.vehicle_licenses
  deferrable initially deferred for each row execute function public.check_license_renewed();
create constraint trigger check_license_renewed after insert or update on public.personal_licenses
  deferrable initially deferred for each row execute function public.check_license_renewed();

revoke execute on function public.check_license_renewed() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Adding a license, or renewing one
-- ---------------------------------------------------------------------------
-- save_license(p jsonb) → { ok: true, id, kind } | { ok: false, code, field?, message }
--
-- p: kind ('vehicle' | 'personal'), customer_id, issued_on?, expires_on, number?, notes?,
--    vehicle: vehicle_id | new_vehicle {plate, make?, model?, year?}, policy_id?
--    personal: type_id, category?
--    renewed_from_id?: the old license, which becomes 'renewed'. Its number carries over when
--    no new one is typed (a driving license keeps its number).
--
-- It runs as the database owner, to write the encrypted number and carry it over on a renewal
-- (staff never read number_enc). The rights are checked here first: licenses (not followup);
-- customers for a new vehicle. The audit log still records the person (D-17).

create function public.save_license(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := p ->> 'kind';
  v_staff uuid := public.current_staff_id();
  v_customer uuid;
  v_vehicle uuid;
  v_policy uuid;
  v_type uuid;
  v_issued date;
  v_expires date;
  v_number text := public.normalize_identity(nullif(btrim(p ->> 'number'), ''));
  v_from uuid;
  v_from_status text;
  v_from_customer uuid;
  v_from_expires date;
  v_from_enc bytea;
  v_from_hash text;
  v_from_last4 text;
  v_from_vehicle uuid;
  v_id uuid;
  v_constraint text;
begin
  if v_staff is null or not public.has_permission('licenses') or public.staff_role() = 'followup' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية تضيف رخص.');
  end if;
  if v_kind is null or v_kind not in ('vehicle', 'personal') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'kind', 'message', 'اختاري نوع الرخصة.');
  end if;

  begin
    v_customer := (p ->> 'customer_id')::uuid;
    v_from := nullif(p ->> 'renewed_from_id', '')::uuid;
    v_policy := nullif(p ->> 'policy_id', '')::uuid;
    v_type := nullif(p ->> 'type_id', '')::uuid;
    v_issued := nullif(p ->> 'issued_on', '')::date;
    v_expires := nullif(p ->> 'expires_on', '')::date;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'في تاريخ أو اختيار مش مفهوم بالنموذج.');
  end;

  -- A renewal: the old license is this customer's, live, and not renewed yet. Locked.
  if v_from is not null then
    if v_kind = 'vehicle' then
      select l.status, l.customer_id, l.expires_on, l.number_enc, l.number_hash, l.number_last4, l.vehicle_id
        into v_from_status, v_from_customer, v_from_expires, v_from_enc, v_from_hash, v_from_last4, v_from_vehicle
      from public.vehicle_licenses l where l.id = v_from and l.archived_at is null for update;
    else
      select l.status, l.customer_id, l.expires_on, l.number_enc, l.number_hash, l.number_last4
        into v_from_status, v_from_customer, v_from_expires, v_from_enc, v_from_hash, v_from_last4
      from public.personal_licenses l where l.id = v_from and l.archived_at is null for update;
    end if;
    if v_from_status is null then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'الرخصة القديمة مش موجودة.');
    elsif v_from_status = 'renewed' then
      return jsonb_build_object('ok', false, 'code', 'already_renewed', 'message', 'هاي الرخصة انجددت قبل هيك.');
    elsif v_from_status not in ('active', 'awaiting_renewal') then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'الرخصة الملغاة أو المسودة ما بتتجدد.');
    end if;
    -- The customer (and for a vehicle, the vehicle) always come from the old license.
    v_customer := v_from_customer;
  end if;

  if not exists (select 1 from public.customers c where c.id = v_customer and c.archived_at is null) then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'العميل مش موجود أو مؤرشف.');
  end if;

  if v_expires is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'expires_on', 'message', 'تاريخ الانتهاء لازم ينكتب.');
  end if;
  if v_issued is not null and v_issued > v_expires then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'issued_on', 'message', 'تاريخ الإصدار بعد الانتهاء؟');
  end if;
  if v_from is not null and v_expires <= v_from_expires then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'expires_on',
      'message', 'الانتهاء الجديد لازم يكون بعد انتهاء القديمة.');
  end if;
  if nullif(btrim(p ->> 'number'), '') is not null and (v_number is null or length(v_number) not between 3 and 30) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'number', 'message', 'رقم الرخصة مش صحيح.');
  end if;
  if length(coalesce(p ->> 'notes', '')) > 2000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'notes', 'message', 'الملاحظات طويلة كثير.');
  end if;

  if v_kind = 'personal' then
    if v_type is null or not exists (
      select 1 from public.license_types t where t.id = v_type and t.kind = 'personal' and t.archived_at is null
        and (t.is_active or v_from is not null)
    ) then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'type_id', 'message', 'اختاري نوع الرخصة.');
    end if;
    if length(coalesce(p ->> 'category', '')) > 20 then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'category', 'message', 'الفئة طويلة كثير.');
    end if;
  end if;

  begin
    if v_kind = 'vehicle' then
      if v_from is not null then
        v_vehicle := v_from_vehicle;
      elsif nullif(p ->> 'vehicle_id', '') is not null then
        v_vehicle := (p ->> 'vehicle_id')::uuid;
      elsif jsonb_typeof(p -> 'new_vehicle') = 'object' then
        if not public.has_permission('customers') then
          return jsonb_build_object('ok', false, 'code', 'forbidden', 'field', 'vehicle', 'message', 'ما عندك صلاحية تضيف مركبة.');
        end if;
        if public.normalize_plate(p -> 'new_vehicle' ->> 'plate') is null then
          return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle.plate', 'message', 'رقم اللوحة لازم ينكتب.');
        end if;
        insert into public.vehicles (customer_id, plate, make, model, year)
        values (v_customer, btrim(p -> 'new_vehicle' ->> 'plate'), nullif(btrim(p -> 'new_vehicle' ->> 'make'), ''),
                nullif(btrim(p -> 'new_vehicle' ->> 'model'), ''), nullif(p -> 'new_vehicle' ->> 'year', '')::int)
        returning id into v_vehicle;
      else
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle', 'message', 'اختاري المركبة أو ضيفي وحدة.');
      end if;
      if not exists (select 1 from public.vehicles v where v.id = v_vehicle and v.customer_id = v_customer and v.archived_at is null) then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle', 'message', 'المركبة مش لهاد العميل.');
      end if;
      if v_policy is not null and not exists (
        select 1 from public.policies x where x.id = v_policy and x.customer_id = v_customer and x.vehicle_id = v_vehicle
          and x.archived_at is null
      ) then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'policy_id', 'message', 'البوليصة مش لهاي المركبة.');
      end if;

      -- The old one stops being live first (one live license per vehicle); «مجددة» is checked at commit.
      if v_from is not null then
        update public.vehicle_licenses set status = 'renewed' where id = v_from;
      end if;
      insert into public.vehicle_licenses (customer_id, vehicle_id, policy_id, issued_on, expires_on, status,
                                           renewed_from_id, responsible_staff_id, notes)
      values (v_customer, v_vehicle, v_policy, v_issued, v_expires, 'active', v_from, v_staff, nullif(btrim(p ->> 'notes'), ''))
      returning id into v_id;
    else
      if v_from is not null then
        update public.personal_licenses set status = 'renewed' where id = v_from;
      end if;
      insert into public.personal_licenses (customer_id, type_id, category, issued_on, expires_on, status,
                                            renewed_from_id, responsible_staff_id, notes)
      values (v_customer, v_type, nullif(btrim(p ->> 'category'), ''), v_issued, v_expires, 'active', v_from, v_staff,
              nullif(btrim(p ->> 'notes'), ''))
      returning id into v_id;
    end if;

    -- The number: the one typed, or on a renewal the old one carried over (still encrypted).
    if v_number is not null then
      if v_kind = 'vehicle' then
        update public.vehicle_licenses
           set number_enc = extensions.pgp_sym_encrypt(v_number, public.identity_key()),
               number_hash = public.identity_hash(v_number), number_last4 = right(v_number, 4)
         where id = v_id;
      else
        update public.personal_licenses
           set number_enc = extensions.pgp_sym_encrypt(v_number, public.identity_key()),
               number_hash = public.identity_hash(v_number), number_last4 = right(v_number, 4)
         where id = v_id;
      end if;
    elsif v_from_enc is not null then
      if v_kind = 'vehicle' then
        update public.vehicle_licenses set number_enc = v_from_enc, number_hash = v_from_hash, number_last4 = v_from_last4 where id = v_id;
      else
        update public.personal_licenses set number_enc = v_from_enc, number_hash = v_from_hash, number_last4 = v_from_last4 where id = v_id;
      end if;
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'vehicle_licenses_one_live' then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle',
          'message', 'هاي المركبة إلها رخصة سارية. جدّدي الرخصة الموجودة بدل ما تضيفي وحدة جديدة.');
      elsif v_constraint in ('vehicle_licenses_renewed_once', 'personal_licenses_renewed_once') then
        return jsonb_build_object('ok', false, 'code', 'already_renewed', 'message', 'هاي الرخصة انجددت قبل هيك.');
      elsif v_constraint = 'vehicles_plate_key' then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'vehicle.plate',
          'message', 'هاي اللوحة مسجلة على مركبة ثانية.');
      end if;
      raise;
    when check_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'في قيمة مش مقبولة بالنموذج.');
  end;

  return jsonb_build_object('ok', true, 'id', v_id, 'kind', v_kind);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancelling, with a reason (D-20). Runs as the caller: RLS decides.
-- ---------------------------------------------------------------------------

create function public.cancel_license(p_kind text, p_id uuid, p_reason text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  if public.current_staff_id() is null or not public.has_permission('licenses') or public.staff_role() = 'followup' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية تلغي رخص.');
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'reason', 'message', 'سبب الإلغاء لازم ينكتب.');
  end if;
  if p_kind = 'vehicle' then
    select status into v_status from public.vehicle_licenses where id = p_id and archived_at is null for update;
  elsif p_kind = 'personal' then
    select status into v_status from public.personal_licenses where id = p_id and archived_at is null for update;
  end if;
  if v_status is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'الرخصة مش موجودة.');
  elsif v_status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'هاي الرخصة ملغاة من قبل.');
  elsif v_status = 'renewed' then
    return jsonb_build_object('ok', false, 'code', 'already_renewed', 'message', 'الرخصة المجددة ما بتتلغى. ألغي الجديدة إذا لازم.');
  end if;
  perform set_config('app.reason', btrim(p_reason), true);
  if p_kind = 'vehicle' then
    update public.vehicle_licenses set status = 'cancelled', cancel_reason = btrim(p_reason) where id = p_id;
  else
    update public.personal_licenses set status = 'cancelled', cancel_reason = btrim(p_reason) where id = p_id;
  end if;
  perform set_config('app.reason', '', true);
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- The list (D-35, D-36): search, state, one page at a time. Security invoker: RLS decides.
-- ---------------------------------------------------------------------------
-- One shape for both kinds: subject is the plate (vehicle) or the license type (personal), and
-- detail the make, model and year, or the class.

create function public.license_list(
  p_kind text default 'vehicle',
  p_q text default null,
  p_state text default 'all',
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  customer_id uuid,
  customer_number text,
  customer_name text,
  subject text,
  detail text,
  number_last4 text,
  expires_on date,
  policy_id uuid,
  policy_number text,
  responsible text,
  state text,
  days_left integer,
  total bigint
)
language sql stable security invoker
set search_path = ''
as $$
  with term as (
    select
      nullif(btrim(p_q), '') as raw,
      replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      public.normalize_plate(p_q) as digits
  ),
  lic as (
    select l.id, l.customer_id, v.plate as subject,
           nullif(concat_ws(' ', v.make, v.model, v.year::text), '') as detail,
           l.number_last4, l.expires_on, l.policy_id, l.responsible_staff_id, l.state, l.days_left, l.archived_at,
           v.plate_norm, null::text as type_norm
    from public.vehicle_licenses_with_state l
    join public.vehicles v on v.id = l.vehicle_id
    where p_kind = 'vehicle'
    union all
    select l.id, l.customer_id, t.name, l.category, l.number_last4, l.expires_on, null::uuid,
           l.responsible_staff_id, l.state, l.days_left, l.archived_at, null::text, t.name_norm
    from public.personal_licenses_with_state l
    join public.license_types t on t.id = l.type_id
    where p_kind = 'personal'
  ),
  found as (
    select r.*, c.number as cust_number, c.full_name as cust_name
    from lic r
    join public.customers c on c.id = r.customer_id
    cross join term t
    where r.archived_at is null
      and (p_state = 'all' or r.state = p_state)
      and (
        t.raw is null
        or (t.name_q is not null and (c.name_norm like '%' || t.name_q || '%' or r.type_norm like '%' || t.name_q || '%'))
        or (length(t.digits) >= 4 and r.plate_norm like '%' || t.digits || '%')
        or (length(t.digits) >= 3 and r.number_last4 = right(t.digits, 4))
      )
  ),
  total as (select count(*) as n from found)
  select f.id, f.customer_id, f.cust_number, f.cust_name, f.subject, f.detail, f.number_last4, f.expires_on,
         f.policy_id, po.number, public.staff_name(f.responsible_staff_id), f.state, f.days_left, tt.n
  from found f
  cross join total tt
  left join public.policies po on po.id = f.policy_id
  order by f.expires_on, f.id
  offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
  limit least(greatest(p_page_size, 1), 100)
$$;

-- The numbers above the list: active, expiring within 7 days, expired and not renewed, and
-- renewed this month (the new ones added as renewals since the 1st, Palestine time).
create function public.license_stats(p_kind text default 'vehicle')
returns table (active bigint, expiring bigint, expired bigint, renewed_this_month bigint, vehicle_total bigint, personal_total bigint)
language sql stable security invoker
set search_path = ''
as $$
  with v as (select state, renewed_from_id, created_at from public.vehicle_licenses_with_state where archived_at is null),
       pe as (select state, renewed_from_id, created_at from public.personal_licenses_with_state where archived_at is null),
       k as (select * from v where p_kind = 'vehicle' union all select * from pe where p_kind = 'personal')
  select
    count(*) filter (where state = 'active'),
    count(*) filter (where state = 'expiring'),
    count(*) filter (where state = 'expired'),
    count(*) filter (where renewed_from_id is not null
                       and (created_at at time zone 'Asia/Hebron')::date >= date_trunc('month', public.today_hebron())::date),
    (select count(*) from v where state not in ('renewed', 'cancelled')),
    (select count(*) from pe where state not in ('renewed', 'cancelled'))
  from k
$$;

-- ---------------------------------------------------------------------------
-- One license's page (4.9), with its renewal chain
-- ---------------------------------------------------------------------------

create function public.license_detail(p_kind text, p_id uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  r jsonb;
  chain jsonb;
begin
  if p_kind = 'vehicle' then
    select jsonb_build_object(
      'id', l.id, 'kind', 'vehicle', 'state', l.state, 'status', l.status, 'days_left', l.days_left,
      'issued_on', l.issued_on, 'expires_on', l.expires_on, 'number_last4', l.number_last4,
      'cancel_reason', l.cancel_reason, 'notes', l.notes, 'created_at', l.created_at,
      'created_by', public.staff_name(l.created_by), 'responsible', public.staff_name(l.responsible_staff_id),
      'renewed_from_id', l.renewed_from_id,
      'customer', jsonb_build_object('id', c.id, 'number', c.number, 'name', c.full_name),
      'vehicle', jsonb_build_object('id', v.id, 'plate', v.plate, 'make', v.make, 'model', v.model, 'year', v.year),
      'policy', case when po.id is not null then jsonb_build_object('id', po.id, 'number', po.number) end,
      'type', null, 'category', null)
    into r
    from public.vehicle_licenses_with_state l
    join public.customers c on c.id = l.customer_id
    join public.vehicles v on v.id = l.vehicle_id
    left join public.policies po on po.id = l.policy_id
    where l.id = p_id and l.archived_at is null;

    with recursive older as (
      select x.id, x.renewed_from_id, 1 as d from public.vehicle_licenses x where x.id = (r ->> 'renewed_from_id')::uuid
      union all
      select x.id, x.renewed_from_id, o.d + 1 from public.vehicle_licenses x join older o on x.id = o.renewed_from_id where o.d < 50
    ), newer as (
      select x.id, 1 as d from public.vehicle_licenses x where x.renewed_from_id = p_id
      union all
      select x.id, n.d + 1 from public.vehicle_licenses x join newer n on x.renewed_from_id = n.id where n.d < 50
    )
    select jsonb_agg(jsonb_build_object('id', x.id, 'issued_on', x.issued_on, 'expires_on', x.expires_on,
                                        'status', x.status, 'is_this', x.id = p_id) order by x.expires_on desc)
    into chain
    from public.vehicle_licenses x
    where x.id = p_id or x.id in (select id from older) or x.id in (select id from newer);
  elsif p_kind = 'personal' then
    select jsonb_build_object(
      'id', l.id, 'kind', 'personal', 'state', l.state, 'status', l.status, 'days_left', l.days_left,
      'issued_on', l.issued_on, 'expires_on', l.expires_on, 'number_last4', l.number_last4,
      'cancel_reason', l.cancel_reason, 'notes', l.notes, 'created_at', l.created_at,
      'created_by', public.staff_name(l.created_by), 'responsible', public.staff_name(l.responsible_staff_id),
      'renewed_from_id', l.renewed_from_id,
      'customer', jsonb_build_object('id', c.id, 'number', c.number, 'name', c.full_name),
      'vehicle', null, 'policy', null,
      'type', jsonb_build_object('id', t.id, 'name', t.name), 'category', l.category)
    into r
    from public.personal_licenses_with_state l
    join public.customers c on c.id = l.customer_id
    join public.license_types t on t.id = l.type_id
    where l.id = p_id and l.archived_at is null;

    with recursive older as (
      select x.id, x.renewed_from_id, 1 as d from public.personal_licenses x where x.id = (r ->> 'renewed_from_id')::uuid
      union all
      select x.id, x.renewed_from_id, o.d + 1 from public.personal_licenses x join older o on x.id = o.renewed_from_id where o.d < 50
    ), newer as (
      select x.id, 1 as d from public.personal_licenses x where x.renewed_from_id = p_id
      union all
      select x.id, n.d + 1 from public.personal_licenses x join newer n on x.renewed_from_id = n.id where n.d < 50
    )
    select jsonb_agg(jsonb_build_object('id', x.id, 'issued_on', x.issued_on, 'expires_on', x.expires_on,
                                        'status', x.status, 'is_this', x.id = p_id) order by x.expires_on desc)
    into chain
    from public.personal_licenses x
    where x.id = p_id or x.id in (select id from older) or x.id in (select id from newer);
  end if;

  if r is null then
    return null;
  end if;
  return r || jsonb_build_object('chain', coalesce(chain, '[]'::jsonb));
end;
$$;

revoke execute on function
  public.save_license(jsonb),
  public.cancel_license(text, uuid, text),
  public.license_list(text, text, text, integer, integer),
  public.license_stats(text),
  public.license_detail(text, uuid)
from public, anon;
grant execute on function
  public.save_license(jsonb),
  public.cancel_license(text, uuid, text),
  public.license_list(text, text, text, integer, integer),
  public.license_stats(text),
  public.license_detail(text, uuid)
to authenticated;
