-- Clears the demo data (made-up, for the marketing video) in ONE statement, so it can run over a
-- direct database link (npm run demo:clear), which takes one command at a time. Same as
-- clear-test-data.sql: refuses once a real import was committed; keeps staff, settings and lists.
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
  cols text;
begin
  if exists (select 1 from public.import_jobs where status in ('committing', 'done', 'failed')) then
    raise exception 'an import was already committed: this database holds real data, nothing was cleared';
  end if;

  create temporary table keep_sources on commit drop as
    select * from public.referral_sources where customer_id is null;

  foreach t in array tables loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
  execute 'truncate ' || (select string_agg(format('public.%I', x), ', ') from unnest(tables) x);
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'referral_sources' and is_generated = 'NEVER';
  execute format('insert into public.referral_sources (%s) select %s from keep_sources', cols, cols);
  foreach t in array tables loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;

  alter sequence public.customer_number_seq restart with 1;
  alter sequence public.receivable_number_seq restart with 1;
  alter sequence public.payment_number_seq restart with 1;
end;
$$;
