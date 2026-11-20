-- Demo data for a marketing video: a small but varied office, every screen with something on it.
-- All names, numbers and plates are made up (D-32). Dates are relative to today, so it looks
-- current whenever it runs. It goes in through the app's own functions (save_customer,
-- create_policy, renew_policy, save_license, record_payment, reverse_payment, ...) as the first
-- active manager, so it is exactly what staff would make by hand.
--
-- Run (needs the database link with its password in .env.local as DEMO_DB_URL):
--   npm run demo:data
-- Remove afterwards, before the real data: scripts/clear-test-data.sql (it clears everything
-- when no real import was committed).
--
-- Refuses if the database already has customers or a committed import. It is ONE statement, so
-- it runs over a direct database link too, and it is all or nothing.

do $outer$
declare
  v_staff uuid;
  v_user uuid;
begin
  if exists (select 1 from public.import_jobs where status in ('committing', 'done')) then
    raise exception 'a real import was committed: no demo data here';
  end if;
  if exists (select 1 from public.customers) then
    raise exception 'the database already has customers: demo data goes into an empty one';
  end if;

  -- Who enters it: the first active manager with a sign-in.
  select s.id, s.user_id into v_staff, v_user
  from public.staff s
  where s.role = 'owner' and s.is_active and s.user_id is not null and s.archived_at is null
  order by s.created_at limit 1;
  if v_staff is null then
    raise exception 'no active manager with a sign-in to enter the data as';
  end if;
  perform set_config('demo.staff', v_staff::text, true);

  -- Lists (kept by the wipes; added only if missing).
insert into public.insurance_companies (name)
select n from unnest(array['الأمان للتأمين', 'الريادة للتأمين', 'التكافل']) n
where not exists (select 1 from public.insurance_companies c where c.name = n);

insert into public.insurance_types (name, subject)
select n, s from (values ('سيارة إلزامي', 'vehicle'), ('سيارة شامل', 'vehicle'), ('تأمين صحي', 'none'),
                         ('تأمين منزل', 'property'), ('تأمين محل تجاري', 'property'), ('تأمين سفر', 'none')) v(n, s)
where not exists (select 1 from public.insurance_types t where t.name = v.n);

insert into public.license_types (name, kind)
select n, k from (values ('ترخيص مركبة', 'vehicle'), ('رخصة سواقة', 'personal'), ('رخصة مهنة', 'personal')) v(n, k)
where not exists (select 1 from public.license_types t where t.name = v.n);

insert into public.referral_sources (name, kind)
select n, k from (values ('إعلان فيسبوك', 'ad'), ('لافتة المكتب', 'ad'), ('صديق', 'person')) v(n, k)
where not exists (select 1 from public.referral_sources r where r.name = v.n);

insert into public.ledgers (kind, number, label, started_on)
select 'receipts', 1, 'دفتر الوصولات', public.today_hebron() - 60
where not exists (select 1 from public.ledgers l where l.kind = 'receipts' and l.number = 1);

  -- From here on, as the manager (RLS and every check apply, like a person in the app).
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';

declare
  t date := public.today_hebron();
  me uuid := current_setting('demo.staff')::uuid;
  co1 uuid := (select id from public.insurance_companies where name = 'الأمان للتأمين');
  co2 uuid := (select id from public.insurance_companies where name = 'الريادة للتأمين');
  co3 uuid := (select id from public.insurance_companies where name = 'التكافل');
  ty_must uuid := (select id from public.insurance_types where name = 'سيارة إلزامي');
  ty_full uuid := (select id from public.insurance_types where name = 'سيارة شامل');
  ty_health uuid := (select id from public.insurance_types where name = 'تأمين صحي');
  ty_home uuid := (select id from public.insurance_types where name = 'تأمين منزل');
  ty_shop uuid := (select id from public.insurance_types where name = 'تأمين محل تجاري');
  ty_travel uuid := (select id from public.insurance_types where name = 'تأمين سفر');
  lt_car uuid := (select id from public.license_types where name = 'ترخيص مركبة');
  lt_drive uuid := (select id from public.license_types where name = 'رخصة سواقة');
  lt_job uuid := (select id from public.license_types where name = 'رخصة مهنة');
  src_fb uuid := (select id from public.referral_sources where name = 'إعلان فيسبوك');
  src_friend uuid := (select id from public.referral_sources where name = 'صديق');
  ledger uuid := (select id from public.ledgers where kind = 'receipts' and number = 1);
  c uuid[] := '{}';
  r jsonb;
  pol uuid;
  veh uuid;
  pay uuid;
  i int;
  people text[][] := array[
    array['أحمد سمير عودة', '+970599100201', 'رام الله، الطيرة', 'yes'],
    array['ليلى محمود خليل', '+970599100202', 'البيرة، أم الشرايط', 'yes'],
    array['خالد يوسف حمدان', '+970569100203', 'نابلس، رفيديا', 'yes'],
    array['رنا إبراهيم منصور', '+970599100204', 'رام الله، البالوع', 'yes'],
    array['عمر جمال درويش', '+972549100205', 'جنين، الحي الشرقي', 'no'],
    array['سلمى فؤاد زيدان', '+970599100206', 'بيت لحم، باب الزقاق', 'yes'],
    array['مؤسسة الرواد للتجارة', '+970599100207', 'الخليل، عين سارة', 'yes'],
    array['يوسف علي قاسم', '+970569100208', 'طولكرم، شويكة', 'yes'],
    array['هدى ناصر الشريف', '+970599100209', 'بيرزيت', 'yes'],
    array['مازن رشيد عيسى', '+970599100210', 'رام الله، الماصيون', 'yes'],
    array['نور كمال صالح', '+970569100211', 'أريحا، المدينة', 'yes'],
    array['سامي حسن النجار', '+970599100212', 'قلقيلية، النقار', 'yes']
  ];
begin
  -- Customers, through the same function as «إضافة عميل».
  for i in 1 .. array_length(people, 1) loop
    r := public.save_customer(jsonb_build_object(
      'full_name', people[i][1], 'area', people[i][3],
      'whatsapp_consent', people[i][4] = 'yes',
      'referral_source_id', case when i % 3 = 0 then src_fb when i % 4 = 0 then src_friend end,
      'phones', jsonb_build_array(jsonb_build_object('phone', people[i][2], 'label', null))
    ), true);
    if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'customer %: %', people[i][1], r; end if;
    c := c || (r ->> 'id')::uuid;
  end loop;

  -- Policies in every state the screens show.
  -- 1 Ahmad: comprehensive car, expired 4 days ago (on today's list, red).
  r := public.create_policy(jsonb_build_object('customer_id', c[1], 'type_id', ty_full, 'company_id', co1,
        'number', 'AM-2025-1041', 'issued_on', t - 369, 'starts_on', t - 369, 'expires_on', t - 4, 'premium', 2400, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '7-4521-95', 'make', 'Kia', 'model', 'Sportage', 'year', 2021)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 1: %', r; end if;
  -- 2 Laila: compulsory car, ends in 2 days.
  r := public.create_policy(jsonb_build_object('customer_id', c[2], 'type_id', ty_must, 'company_id', co2,
        'number', 'RD-2025-2210', 'starts_on', t - 363, 'expires_on', t + 2, 'premium', 950, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '9-3318-96', 'make', 'Hyundai', 'model', 'i20', 'year', 2019)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 2: %', r; end if;
  -- 3 Khaled: comprehensive, ends in 6 days.
  r := public.create_policy(jsonb_build_object('customer_id', c[3], 'type_id', ty_full, 'company_id', co3,
        'number', 'SN-2025-0877', 'starts_on', t - 359, 'expires_on', t + 6, 'premium', 3100, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '4-7765-91', 'make', 'Toyota', 'model', 'Corolla', 'year', 2022)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 3: %', r; end if;
  -- 4 Rana: home, ends in 20 days.
  r := public.create_policy(jsonb_build_object('customer_id', c[4], 'type_id', ty_home, 'company_id', co1,
        'number', 'AM-2025-1320', 'starts_on', t - 345, 'expires_on', t + 20, 'premium', 1200, 'currency', 'ILS',
        'new_property', jsonb_build_object('kind', 'apartment', 'address', 'عمارة الياسمين، الطابق الثالث', 'area', 'رام الله، البالوع')));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 4: %', r; end if;
  -- 5 Omar (no WhatsApp consent): compulsory, in force for months.
  r := public.create_policy(jsonb_build_object('customer_id', c[5], 'type_id', ty_must, 'company_id', co2,
        'number', 'RD-2026-0310', 'starts_on', t - 120, 'expires_on', t + 245, 'premium', 900, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '2-1190-97', 'make', 'Skoda', 'model', 'Octavia', 'year', 2018)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 5: %', r; end if;
  -- 6 Salma: health, in force, in dinars.
  r := public.create_policy(jsonb_build_object('customer_id', c[6], 'type_id', ty_health, 'company_id', co3,
        'number', 'SN-2026-0101', 'starts_on', t - 60, 'expires_on', t + 305, 'premium', 450, 'currency', 'JOD'));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 6: %', r; end if;
  -- 7 the trading company: shop, ends in 12 days; and a van, compulsory, in force.
  r := public.create_policy(jsonb_build_object('customer_id', c[7], 'type_id', ty_shop, 'company_id', co1,
        'number', 'AM-2025-1508', 'starts_on', t - 353, 'expires_on', t + 12, 'premium', 4200, 'currency', 'ILS',
        'new_property', jsonb_build_object('kind', 'shop', 'address', 'شارع السلام، بجانب البلدية', 'area', 'الخليل، عين سارة')));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 7a: %', r; end if;
  r := public.create_policy(jsonb_build_object('customer_id', c[7], 'type_id', ty_must, 'company_id', co2,
        'number', 'RD-2026-0455', 'starts_on', t - 90, 'expires_on', t + 275, 'premium', 1400, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '8-6612-93', 'make', 'Mercedes', 'model', 'Vito', 'year', 2020)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 7b: %', r; end if;
  -- 8 Yousef: last year's policy renewed into this year's (the renewal history).
  r := public.create_policy(jsonb_build_object('customer_id', c[8], 'type_id', ty_full, 'company_id', co3,
        'number', 'SN-2025-0640', 'starts_on', t - 380, 'expires_on', t - 15, 'premium', 2800, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '5-2047-95', 'make', 'Volkswagen', 'model', 'Golf', 'year', 2020)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 8: %', r; end if;
  pol := (r ->> 'id')::uuid;
  veh := (select vehicle_id from public.policies where id = pol);
  r := public.renew_policy(pol, jsonb_build_object('customer_id', c[8], 'type_id', ty_full, 'company_id', co3,
        'number', 'SN-2026-0712', 'starts_on', t - 15, 'expires_on', t + 350, 'premium', 2950, 'currency', 'ILS', 'vehicle_id', veh));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'renewal 8: %', r; end if;
  -- 9 Huda: travel, in force.
  r := public.create_policy(jsonb_build_object('customer_id', c[9], 'type_id', ty_travel, 'company_id', co1,
        'number', 'AM-2026-2001', 'starts_on', t - 3, 'expires_on', t + 27, 'premium', 180, 'currency', 'USD'));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 9: %', r; end if;
  -- 10 Mazen: compulsory, ends tomorrow.
  r := public.create_policy(jsonb_build_object('customer_id', c[10], 'type_id', ty_must, 'company_id', co2,
        'number', 'RD-2025-2290', 'starts_on', t - 364, 'expires_on', t + 1, 'premium', 980, 'currency', 'ILS',
        'new_vehicle', jsonb_build_object('plate', '6-9034-94', 'make', 'Peugeot', 'model', '301', 'year', 2017)));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'policy 10: %', r; end if;

  -- Licenses: a vehicle license ending soon, one expired, and personal ones.
  r := public.save_license(jsonb_build_object('kind', 'vehicle', 'customer_id', c[1], 'type_id', lt_car,
        'vehicle_id', (select id from public.vehicles where customer_id = c[1] limit 1), 'issued_on', t - 360, 'expires_on', t + 5));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'license 1: %', r; end if;
  r := public.save_license(jsonb_build_object('kind', 'vehicle', 'customer_id', c[3], 'type_id', lt_car,
        'vehicle_id', (select id from public.vehicles where customer_id = c[3] limit 1), 'issued_on', t - 375, 'expires_on', t - 10));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'license 2: %', r; end if;
  r := public.save_license(jsonb_build_object('kind', 'personal', 'customer_id', c[11], 'type_id', lt_drive,
        'category', 'B', 'issued_on', t - 1800, 'expires_on', t + 9));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'license 3: %', r; end if;
  r := public.save_license(jsonb_build_object('kind', 'personal', 'customer_id', c[12], 'type_id', lt_job,
        'issued_on', t - 200, 'expires_on', t + 160));
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'license 4: %', r; end if;

  -- Money: full, partial, by cheque and transfer, one corrected (reversed), with paper receipts.
  r := public.record_payment(p_customer => c[5], p_amount => 900, p_currency => 'ILS', p_method => 'cash',
        p_paid_at => now() - interval '20 days', p_paper_ref => jsonb_build_object('ledger_id', ledger, 'page', 3, 'receipt_no', '1204'));
  if r ->> 'payment_id' is null then raise exception 'payment 5: %', r; end if;
  r := public.record_payment(p_customer => c[7], p_amount => 2000, p_currency => 'ILS', p_method => 'cheque',
        p_method_details => jsonb_build_object('cheque_no', '30045', 'bank', 'بنك فلسطين', 'due_on', t + 30),
        p_paid_at => now() - interval '8 days', p_paper_ref => jsonb_build_object('ledger_id', ledger, 'page', 4, 'receipt_no', '1215'));
  if r ->> 'payment_id' is null then raise exception 'payment 7: %', r; end if;
  r := public.record_payment(p_customer => c[8], p_amount => 2950, p_currency => 'ILS', p_method => 'transfer',
        p_method_details => jsonb_build_object('reference', 'TRX-88213'), p_paid_at => now() - interval '14 days');
  if r ->> 'payment_id' is null then raise exception 'payment 8: %', r; end if;
  r := public.record_payment(p_customer => c[6], p_amount => 450, p_currency => 'JOD', p_method => 'cash',
        p_paid_at => now() - interval '40 days', p_paper_ref => jsonb_build_object('ledger_id', ledger, 'page', 2, 'receipt_no', '1188'));
  if r ->> 'payment_id' is null then raise exception 'payment 6: %', r; end if;
  r := public.record_payment(p_customer => c[3], p_amount => 1500, p_currency => 'ILS', p_method => 'cash',
        p_paid_at => now() - interval '2 hours', p_paper_ref => jsonb_build_object('ledger_id', ledger, 'page', 5, 'receipt_no', '1230'));
  if r ->> 'payment_id' is null then raise exception 'payment 3: %', r; end if;
  r := public.record_payment(p_customer => c[1], p_amount => 500, p_currency => 'ILS', p_method => 'cash',
        p_paid_at => now() - interval '1 hour', p_paper_ref => jsonb_build_object('ledger_id', ledger, 'page', 5, 'receipt_no', '1231'));
  if r ->> 'payment_id' is null then raise exception 'payment 1: %', r; end if;
  -- A payment entered twice by mistake, corrected with a reversal (D-15).
  r := public.record_payment(p_customer => c[4], p_amount => 300, p_currency => 'ILS', p_method => 'cash',
        p_paid_at => now() - interval '3 days');
  if r ->> 'payment_id' is null then raise exception 'payment 4: %', r; end if;
  pay := (r ->> 'payment_id')::uuid;
  perform public.reverse_payment(pay, 'انسجلت مرتين بالغلط');
  r := public.record_payment(p_customer => c[4], p_amount => 300, p_currency => 'ILS', p_method => 'cash',
        p_paid_at => now() - interval '3 days' + interval '5 minutes', p_paper_ref => jsonb_build_object('ledger_id', ledger, 'page', 4, 'receipt_no', '1222'));
  if r ->> 'payment_id' is null then raise exception 'payment 4b: %', r; end if;
end;

  -- The reminder engine (as itself, like the nightly run): today's list and the ready messages.
  execute 'reset role';
  perform public.generate_reminders(public.today_hebron());

  -- Back as the manager: a WhatsApp message sent, a call result, and a portal link.
  execute 'set local role authenticated';

declare
  f record;
  r jsonb;
  n int := 0;
begin
  for f in select ft.id, ft.customer_id from public.follow_up_tasks ft
           join public.customers c on c.id = ft.customer_id
           where ft.status <> 'closed' and c.whatsapp_consent order by ft.due_on limit 2 loop
    n := n + 1;
    r := public.start_whatsapp(f.id, 'message');
    if coalesce((r ->> 'ok')::boolean, false) then
      perform public.mark_whatsapp_sent((r ->> 'attempt_id')::uuid);
    end if;
    if n = 1 then
      r := public.save_contact_result(jsonb_build_object('follow_up_id', f.id, 'outcome', 'will_renew',
        'next_step', 'wait_renewal', 'next_on', public.today_hebron() + 1, 'note', 'بيمرّ عالمكتب بكرة يجدد', 'kind', 'whatsapp_call'));
      if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'contact result: %', r; end if;
    end if;
  end loop;
  perform public.send_portal_link((select id from public.customers where full_name = 'أحمد سمير عودة'));
end;

  execute 'reset role';
end;
$outer$;
