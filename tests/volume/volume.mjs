// 10.4 The volume test: a database with twice the office's data, and every list, search and
// report timed as the manager. The bar (PLAN.md): each opens in under two seconds.
//
//   npm run test:volume                       100,000 customers (twice the office's ~50,000)
//   npm run test:volume -- --customers=20000  smaller, for a quick try
//
// It runs on PGlite (Postgres in Node, the same as test:db) with every migration, so nothing
// touches a real project and every name is made up (D-32). PGlite is one process and slower
// than the server, so passing here is on the safe side.

import { addStaff, as, freshDb } from "../db/harness.mjs";

const arg = process.argv.find((a) => a.startsWith("--customers="));
const CUSTOMERS = arg ? Number(arg.split("=")[1]) : 100_000;
const LIMIT_MS = 2000;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const db = await freshDb();
const owner = await addStaff(db, { role: "owner", mfa: false });
const staff = await addStaff(db, { role: "office" });
log(`migrations done; filling ${CUSTOMERS} customers`);

const step = async (label, sql) => {
  const t = Date.now();
  await db.exec(sql);
  log(`${label}: ${((Date.now() - t) / 1000).toFixed(1)}s`);
};

// Made-up names and numbers only. Spread over the last two years so the dates and states vary.
await step("lookups", `
  insert into public.insurance_companies (name) values ('شركة أ'), ('شركة ب'), ('شركة ج'), ('شركة د');
  insert into public.insurance_types (name, subject) values ('سيارة إلزامي', 'vehicle'), ('سيارة شامل', 'vehicle'), ('منزل', 'property'), ('صحي', 'none');
`);
await step("customers", `
  insert into public.customers (full_name, area, whatsapp_consent, notes)
  select (array['محمد','أحمد','خالد','يوسف','سامي','ليلى','رنا','سهى','نور','ريم'])[1 + g % 10] || ' ' ||
         (array['عبد الله','إبراهيم','حسن','علي','سليم','جمال','ماهر','ناصر'])[1 + (g / 10) % 8] || ' ' ||
         (array['عودة','خليل','سعيد','حمدان','نصار','عيسى','شاهين','داود','يونس','قاسم','منصور','زيدان'])[1 + (g / 80) % 12] || ' ' || g,
    (array['رام الله','نابلس','الخليل','بيت لحم','جنين','طولكرم'])[1 + g % 6], g % 3 <> 0, 'volume test'
  from generate_series(1, ${CUSTOMERS}) g;
`);
await step("phones", `
  insert into public.customer_phones (customer_id, phone, is_primary)
  select id, '+97059' || lpad((row_number() over (order by number))::text, 7, '0'), true from public.customers;
`);
await step("vehicles", `
  insert into public.vehicles (customer_id, plate)
  select id, (n % 9 + 1) || '-' || lpad((n % 9973)::text, 4, '0') || '-' || lpad((n / 9973)::text, 2, '0')
  from (select id, row_number() over (order by number) n from public.customers) c where n % 3 <> 0;
`);
await step("policies", `
  insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on, premium)
  select 'VT-' || n, v.customer_id,
    (select id from public.insurance_types where name = 'سيارة إلزامي'),
    (select id from public.insurance_companies order by name offset (n % 4) limit 1),
    v.id, d, d + 365, 800 + (n % 20) * 50
  from (select v.*, row_number() over (order by v.plate_norm) n, current_date - 600 + (row_number() over (order by v.plate_norm) % 700)::int d
        from public.vehicles v) v;
`);
await step("receivables", `
  insert into public.receivables (customer_id, policy_id, description, amount, due_on)
  select customer_id, id, 'قسط ' || number, premium, starts_on from public.policies;
`);
await step("payments + splits", `
  begin;
  create temp table pay as
    select gen_random_uuid() as id, r.id as receivable_id, r.customer_id, r.amount, r.due_on,
      case when row_number() over (order by r.number) % 2 = 0 then r.amount else round(r.amount / 2, 2) end as paid
    from public.receivables r where r.due_on < current_date;
  insert into public.payments (id, customer_id, amount, currency, method, paid_at, received_by)
  select id, customer_id, paid, 'ILS', 'cash', due_on + time '10:00', '${staff.staffId}' from pay;
  insert into public.payment_allocations (payment_id, receivable_id, amount) select id, receivable_id, paid from pay;
  commit;
`);
await db.exec("analyze");

const counts = (await db.query(`select
  (select count(*) from public.customers) customers, (select count(*) from public.policies) policies,
  (select count(*) from public.receivables) receivables, (select count(*) from public.payments) payments,
  (select count(*) from public.audit_log) audit`)).rows[0];
log("data:", JSON.stringify(counts));

const someCustomer = (await db.query("select customer_id from public.payments limit 1")).rows[0].customer_id;
const period = JSON.stringify({ from: "2025-01-01", to: "2026-12-31" });

const probes = [
  ["customers: first page", "select * from public.customer_list()"],
  ["customers: search a name", "select * from public.customer_list(p_q => 'عوده')"],
  ["customers: search a phone", "select * from public.customer_list(p_q => '0590004')"],
  ["customers: search a plate", "select * from public.customer_list(p_q => '7-45')"],
  ["customer: statement", `select * from public.customer_statement('${someCustomer}')`],
  ["customer: statement totals", `select * from public.customer_statement_totals('${someCustomer}')`],
  ["policies: list", "select * from public.policy_list()"],
  ["policies: search", "select * from public.policy_list(p_q => 'VT-123')"],
  ["policies: state counts", "select * from public.policy_state_counts()"],
  ["receivables: open", "select * from public.receivable_list()"],
  ["finance: stats", "select public.finance_stats()"],
  ["finance: cashbox", `select public.cashbox(current_date, '${staff.staffId}')`],
  ["expiring board", "select * from public.expiring_board()"],
  ["expiring stats", "select public.expiring_board_stats(30)"],
  ["follow-up queue", "select * from public.followup_queue()"],
  ["follow-up stats", "select public.followup_stats()"],
  ["messages", "select * from public.message_list()"],
  ["licenses", "select * from public.license_list()"],
  ["overview", "select public.overview_stats()"],
  ["quick search: name", "select public.search_all('محمد خليل')"],
  ["quick search: plate", "select public.search_all('7-4521')"],
  ["advanced: policies", `select public.advanced_policies('{"company":null}'::jsonb)`],
  ["advanced: payments", `select public.advanced_payments('{"min":"500"}'::jsonb)`],
  ["audit log", "select * from public.audit_list()"],
  ["audit log: finance", "select * from public.audit_list(p_category => 'finance')"],
  ...["payments", "receivables", "payments_by_staff", "by_company", "policies", "renewals", "licenses", "no_reply", "contacts", "customers"].map(
    (k) => [`report: ${k}`, `select public.report_${k}('${period}'::jsonb)`],
  ),
];

let failed = 0;
for (const [label, sql] of probes) {
  const t = performance.now();
  let note = "";
  try {
    await as(db, owner, (tx) => tx.query(sql));
  } catch (e) {
    note = ` ERROR ${e.message}`;
  }
  const ms = Math.round(performance.now() - t);
  const bad = note || ms > LIMIT_MS;
  if (bad) failed += 1;
  console.log(`${bad ? "✖" : "✔"} ${String(ms).padStart(6)} ms  ${label}${note}`);
}
console.log(failed ? `\n${failed} over ${LIMIT_MS} ms or failed` : `\nall ${probes.length} under ${LIMIT_MS} ms`);
process.exit(failed ? 1 : 0);
