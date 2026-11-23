-- «مسح كل البيانات والبدء من جديد» on the import page (23/11/2026, the project owner's request):
-- the same wipe as scripts/clear-office-data.sql, from the site, before a fresh import.
--
-- Who: the import permission, never followup (the manager has it; she gives it to whoever she
-- wants from the staff screen). Safeguards, all in the database (D-24, D-36):
--   - wipe_counts() shows what will go before anything happens;
--   - the person types «امسح كل البيانات» exactly, or nothing happens;
--   - a full copy of every cleared table is kept in the private schema wipe_backup (the last
--     wipe only: the next wipe replaces it), so a mistake can be brought back by A from there,
--     on top of the daily encrypted backups;
--   - one line in the audit log with who, when and the counts (D-17); the audit log itself is
--     never cleared.
-- What goes and what stays: exactly as clear-office-data.sql (customers and everything on them,
-- the imports; staff, settings, types, companies, ledgers, column mappings and the audit log
-- stay). Numbering starts again from 1. All or nothing: any error and nothing changes.

create schema if not exists wipe_backup;
revoke all on schema wipe_backup from public, anon, authenticated;

-- The tables a wipe clears, in one place for both functions.
create function public.wipe_tables()
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select array[
    'referral_sources', 'customers', 'customer_phones', 'customer_identities', 'vehicles', 'properties',
    'policies', 'vehicle_licenses', 'personal_licenses',
    'receivables', 'payments', 'payment_allocations', 'payment_reversals', 'cash_closings', 'paper_refs',
    'documents', 'contact_logs', 'follow_up_tasks', 'reminders', 'reminder_runs', 'message_attempts',
    'confirmation_links', 'portal_links', 'import_jobs', 'import_rows'
  ]
$$;

-- What a wipe would clear now, for the confirmation on the screen.
create function public.wipe_counts()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_permission('import') or coalesce(public.staff_role(), '') not in ('owner', 'office') then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'customers', (select count(*) from public.customers),
    'policies', (select count(*) from public.policies),
    'licenses', (select count(*) from public.vehicle_licenses) + (select count(*) from public.personal_licenses),
    'receivables', (select count(*) from public.receivables),
    'payments', (select count(*) from public.payments),
    'documents', (select count(*) from public.documents),
    'imports', (select count(*) from public.import_jobs)
  );
end;
$$;

create function public.wipe_office_data(p_confirm text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  counts jsonb;
  t text;
  cols text;
begin
  if not public.has_permission('import') or coalesce(public.staff_role(), '') not in ('owner', 'office') then
    raise exception 'forbidden';
  end if;
  if p_confirm is distinct from 'امسح كل البيانات' then
    raise exception 'invalid_input' using detail = 'the confirmation sentence does not match';
  end if;

  counts := public.wipe_counts();

  -- The copy first: the last wipe's tables, replaced by this one's.
  foreach t in array public.wipe_tables() loop
    execute format('drop table if exists wipe_backup.%I', t);
    execute format('create table wipe_backup.%I as table public.%I', t, t);
  end loop;
  drop table if exists wipe_backup.wipe_info;
  create table wipe_backup.wipe_info as
    select now() as wiped_at, public.current_staff_id() as wiped_by, counts as counts,
           (select last_value from public.customer_number_seq) as customer_number_seq,
           (select last_value from public.receivable_number_seq) as receivable_number_seq,
           (select last_value from public.payment_number_seq) as payment_number_seq;

  -- Referral sources point at customers: the plain ones come back as they were.
  create temporary table keep_sources on commit drop as
    select * from public.referral_sources where customer_id is null;

  foreach t in array public.wipe_tables() loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
  -- No cascade: a table that points at these and isn't in the list stops everything.
  execute 'truncate ' || (select string_agg(format('public.%I', x), ', ') from unnest(public.wipe_tables()) x);
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'referral_sources' and is_generated = 'NEVER';
  execute format('insert into public.referral_sources (%s) select %s from pg_temp.keep_sources', cols, cols);
  foreach t in array public.wipe_tables() loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;

  alter sequence public.customer_number_seq restart with 1;
  alter sequence public.receivable_number_seq restart with 1;
  alter sequence public.payment_number_seq restart with 1;

  perform public.audit_event('archive', 'customers', null, 'مسح كل بيانات المكتب من الموقع قبل استيراد جديد', counts);
  return counts;
end;
$$;

revoke execute on function public.wipe_tables(), public.wipe_counts(), public.wipe_office_data(text) from public, anon;
grant execute on function public.wipe_counts(), public.wipe_office_data(text) to authenticated, service_role;
