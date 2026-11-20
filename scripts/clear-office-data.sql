-- Clears ALL of the office's data so a fresh import can replace it (decided by the project owner,
-- A, 20/11/2026). Like clear-test-data.sql, but for real data: that one refuses once an import was
-- committed; this one refuses unless the person running it says YES below.
--
-- HOW TO RUN (A only, who has the database; docs/DATA-IMPORT.md section 7):
--   1. A green backup first: Actions → Backup → Run workflow (or `gh workflow run backup.yml --ref main`).
--   2. Tell the staff to stop using the system.
--   3. On the line marked >>> below, change 'NO' to 'YES' in your local copy. Never commit it as YES.
--   4. npx supabase db query --remote --yes -f scripts/clear-office-data.sql
--   5. Check the "before" and "after" counts it prints (after: all 0). Then put the line back to 'NO'.
--
-- What goes: customers and everything that hangs on them (phones, identities, vehicles,
-- properties, policies, licenses, receivables, payments and their allocations and corrections,
-- cash closings, paper references, attached documents, follow-up, contacts, reminders, messages,
-- confirmation and portal links) and every import job with its rows. Numbering (C-, receivables,
-- payments) starts again from 1.
-- What stays: staff and their sign-ins and invites, office settings, reminder schedules, insurance
-- types and companies, license types, the plain referral sources, the ledgers list, the saved
-- column mappings (so the same Excel file maps by itself again), the sign-in log, and the audit
-- log, which is never cleared: one more line in it records this wipe, with the counts.
-- Uploaded files stay in Storage (the original Excel files, and attachments, now unlinked).
--
-- All or nothing: every data table forbids delete and truncate (D-16), so the guard is lifted
-- inside this one transaction and put back before it ends. Any error and nothing changes.

begin;

-- >>> The confirmation. 'NO' as committed; 'YES' only in the local copy you run.
select set_config('app.confirm_wipe', 'NO', true);

do $$
begin
  if current_setting('app.confirm_wipe', true) is distinct from 'YES' then
    raise exception 'not confirmed: set the line marked >>> to YES in your local copy (after a green backup). Nothing was cleared.';
  end if;
end;
$$;

create temporary table wipe_counts on commit drop as
  select (select count(*) from public.customers) as customers,
         (select count(*) from public.receivables) as receivables,
         (select count(*) from public.payments) as payments,
         (select count(*) from public.policies) as policies,
         (select count(*) from public.import_jobs) as import_jobs;

select 'before' as at, * from wipe_counts;

-- Referral sources point at customers (a source that is a customer): the plain ones are kept
-- aside and come back as they were; a source that was a customer goes with it.
create temporary table keep_sources on commit drop as
  select * from public.referral_sources where customer_id is null;

do $$
declare
  t text;
  tables text[] := array[
    'referral_sources', 'customers', 'customer_phones', 'customer_identities', 'vehicles', 'properties',
    'policies', 'vehicle_licenses', 'personal_licenses',
    'receivables', 'payments', 'payment_allocations', 'payment_reversals', 'cash_closings', 'paper_refs',
    'documents', 'contact_logs', 'follow_up_tasks', 'reminders', 'reminder_runs', 'message_attempts',
    'confirmation_links', 'portal_links', 'import_jobs', 'import_rows'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
  -- No cascade: a table that points at these and isn't in the list stops everything.
  execute 'truncate ' || (select string_agg(format('public.%I', x), ', ') from unnest(tables) x);
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into t
  from information_schema.columns
  where table_schema = 'public' and table_name = 'referral_sources' and is_generated = 'NEVER';
  execute format('insert into public.referral_sources (%s) select %s from keep_sources', t, t);
  foreach t in array tables loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end;
$$;

alter sequence public.customer_number_seq restart with 1;
alter sequence public.receivable_number_seq restart with 1;
alter sequence public.payment_number_seq restart with 1;

-- The audit log keeps a line for the wipe, with what was there before (D-17).
select public.audit_event('archive', 'customers', null, 'مسح كل بيانات المكتب قبل استيراد جديد (قرار صاحبة المشروع)',
                          (select to_jsonb(w) from wipe_counts w));

select 'after' as at, (select count(*) from public.customers) as customers, (select count(*) from public.receivables) as receivables,
  (select count(*) from public.payments) as payments, (select count(*) from public.policies) as policies,
  (select count(*) from public.import_jobs) as import_jobs;

commit;
