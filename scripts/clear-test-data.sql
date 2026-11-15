-- 11.2 Clears the fake data (D-32, the 50,000 sample customers and everything made for testing)
-- before the office's real data comes in (11.3). Run ONCE, after a green backup, as the
-- database owner:
--   npx supabase db query --remote --yes -f scripts/clear-test-data.sql
--
-- What stays: staff and their sign-ins, office settings, reminder schedules, insurance types and
-- companies, license types, referral sources, the ledgers list, and the audit log (it is never
-- cleared; its old rows point at test records that are gone).
-- What goes: customers and everything that hangs on them (phones, identities, vehicles,
-- properties, policies, licenses, money, documents, follow-up, reminders, portal links) and
-- every import. Numbering (C-, receivables, payments) starts again from 1.
--
-- All or nothing: every data table forbids delete and truncate (D-16), so the guard is lifted
-- inside this one transaction and put back before it ends. It stops by itself when an import
-- has already been committed, so real data can't be wiped by mistake.

begin;

do $$
begin
  if exists (select 1 from public.import_jobs where status in ('committing', 'done', 'failed')) then
    raise exception 'an import was already committed: this database holds real data, nothing was cleared';
  end if;
end;
$$;

select 'before' as at, (select count(*) from public.customers) as customers, (select count(*) from public.receivables) as receivables,
  (select count(*) from public.payments) as payments, (select count(*) from public.policies) as policies;

-- Referral sources point at customers (a source that is a customer): the plain ones are kept
-- aside and come back as they were; a source that was a test customer goes with it.
create temporary table keep_sources on commit drop as
  select * from public.referral_sources where customer_id is null;

do $$
declare
  t text;
  tables text[] := array[
    'referral_sources', 'customers','customer_phones', 'customer_identities', 'vehicles', 'properties',
    'policies', 'vehicle_licenses', 'personal_licenses',
    'receivables', 'payments', 'payment_allocations', 'payment_reversals', 'cash_closings', 'paper_refs',
    'documents', 'contact_logs', 'follow_up_tasks', 'reminders', 'reminder_runs', 'message_attempts',
    'confirmation_links', 'portal_links', 'import_jobs', 'import_rows', 'column_mappings'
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

select 'after' as at, (select count(*) from public.customers) as customers, (select count(*) from public.receivables) as receivables,
  (select count(*) from public.payments) as payments, (select count(*) from public.policies) as policies;

commit;
