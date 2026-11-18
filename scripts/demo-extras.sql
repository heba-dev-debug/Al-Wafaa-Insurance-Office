-- The demo site only (alwafaa-demo, .github/workflows/demo.yml): made-up companies, insurance
-- types, policies, receivables and payments on top of the made-up customers from
-- dev-sample-data.mjs, so every screen has something to show in a video. Never run on the office's
-- database: the workflow refuses the live project, and this file stops if any customer isn't
-- sample data or if policies already exist.

do $$
declare
  sample constant text := 'بيانات تجريبية (dev:sample)';
  staff_id uuid;
  today date := (now() at time zone 'Asia/Hebron')::date;
begin
  if exists (select 1 from public.customers where notes is distinct from sample) then
    raise exception 'Stopped: this database has customers that are not sample data.';
  end if;
  if exists (select 1 from public.policies) then
    raise notice 'Policies already there: nothing to add.';
    return;
  end if;
  select s.id into staff_id from public.staff s
  where s.role = 'owner' and s.is_active and s.archived_at is null order by s.created_at limit 1;
  if staff_id is null then
    raise exception 'Stopped: make the demo manager first (scripts/demo-owner.mjs).';
  end if;

  insert into public.insurance_companies (name, sort_order)
  select v.name, v.n from (values
    ('شركة الأمان للتأمين (تجريبي)', 1), ('شركة الصخرة للتأمين (تجريبي)', 2),
    ('شركة الواحة للتأمين (تجريبي)', 3), ('شركة النخيل للتأمين (تجريبي)', 4)
  ) as v(name, n)
  where not exists (select 1 from public.insurance_companies c where c.name = v.name);

  insert into public.insurance_types (name, subject, sort_order)
  select v.name, v.subject, v.n from (values
    ('تأمين إلزامي', 'vehicle', 1), ('تأمين شامل', 'vehicle', 2), ('طرف ثالث', 'vehicle', 3),
    ('تأمين منزل', 'property', 4), ('تأمين سفر', 'none', 5)
  ) as v(name, subject, n)
  where not exists (select 1 from public.insurance_types t where t.name = v.name);

  -- Vehicle policies: one per car for the first 400 cars, expiring from 3 weeks ago to 10 months
  -- ahead, so «قربت تنتهي», «شغل اليوم» and the dashboard all have rows.
  insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on,
                               premium, status, responsible_staff_id, created_by)
  select
    'DEMO-' || lpad(row_number() over (order by v.id)::text, 5, '0'),
    v.customer_id,
    (select t.id from public.insurance_types t where t.subject = 'vehicle' order by t.sort_order
       offset (abs(hashtext(v.id::text)) % 3) limit 1),
    (select c.id from public.insurance_companies c order by c.sort_order
       offset (abs(hashtext(v.plate)) % 4) limit 1),
    v.id,
    e - 365,
    e,
    (300 + abs(hashtext(v.plate || 'p')) % 2700)::numeric(14, 2),
    'active',
    staff_id,
    staff_id
  from (
    select v.*, today - 21 + (abs(hashtext(v.id::text || 'e')) % 320) as e
    from public.vehicles v
    order by v.id
    limit 400
  ) v;

  -- Home policies for the first 60 properties.
  insert into public.policies (number, customer_id, type_id, company_id, property_id, starts_on, expires_on,
                               premium, status, responsible_staff_id, created_by)
  select
    'DEMO-H' || lpad(row_number() over (order by p.id)::text, 4, '0'),
    p.customer_id,
    (select t.id from public.insurance_types t where t.subject = 'property' limit 1),
    (select c.id from public.insurance_companies c order by c.sort_order limit 1),
    p.id,
    today - 200 + (abs(hashtext(p.id::text)) % 150),
    today - 200 + (abs(hashtext(p.id::text)) % 150) + 365,
    (400 + abs(hashtext(p.id::text || 'p')) % 1600)::numeric(14, 2),
    'active',
    staff_id,
    staff_id
  from (select * from public.properties order by id limit 60) p;

  -- A receivable for most policies (the premium, due a month after it starts).
  insert into public.receivables (customer_id, policy_id, description, amount, due_on, responsible_staff_id, created_by)
  select p.customer_id, p.id, 'قسط بوليصة ' || p.number, p.premium, p.starts_on + 30, staff_id, staff_id
  from public.policies p
  where abs(hashtext(p.id::text || 'r')) % 10 < 7;

  -- Payments on about half of them: some in full, some partly, spread over the last 60 days.
  -- Payments can't be edited after saving (D-15), so each one's id is chosen up front.
  create temp table demo_pay on commit drop as
    select gen_random_uuid() as payment_id, r.id as receivable_id, r.customer_id, r.amount,
      case when abs(hashtext(r.id::text || 'f')) % 3 = 0 then r.amount
           else round(r.amount * (0.3 + (abs(hashtext(r.id::text || 'a')) % 50) / 100.0), 0) end as paid,
      now() - make_interval(days => abs(hashtext(r.id::text || 'd')) % 60) as paid_at,
      (array['cash', 'cash', 'transfer', 'cheque'])[1 + abs(hashtext(r.id::text || 'm')) % 4] as method
    from public.receivables r
    where abs(hashtext(r.id::text || 'y')) % 2 = 0;

  insert into public.payments (id, customer_id, amount, currency, method, paid_at, received_by, created_by, note)
  select payment_id, customer_id, paid, 'ILS', method, paid_at, staff_id, staff_id, 'دفعة تجريبية'
  from demo_pay;

  insert into public.payment_allocations (payment_id, receivable_id, amount)
  select payment_id, receivable_id, paid from demo_pay;
end $$;
