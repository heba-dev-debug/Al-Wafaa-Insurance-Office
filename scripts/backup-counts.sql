-- The backup's fingerprint (BACKUP.md 3, task 10.1): how many rows in every table, and the money
-- totals. Run on the live database right after the dump, and on the restored copy; the two outputs
-- must be the same, line for line. Run with: psql -X -A -t -f scripts/backup-counts.sql
-- Read only.

-- Every table of the app, and the logins and stored files.
select 'rows|' || t.schema || '.' || t.name || '|' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', t.schema, t.name), false, true, '')))[1]::text
from (
  select table_schema as schema, table_name as name
  from information_schema.tables
  where table_type = 'BASE TABLE'
    and (table_schema = 'public' or (table_schema, table_name) in (('auth', 'users'), ('storage', 'objects')))
) t
order by t.schema, t.name;

-- Money, by currency (D-15): what is owed, paid, split, and how many payments were reversed.
select 'money|receivables|' || currency || '|' || sum(amount)::numeric(16, 2) || '|' || count(*)
from public.receivables group by currency order by currency;
select 'money|payments|' || currency || '|' || sum(amount)::numeric(16, 2) || '|' || count(*)
from public.payments group by currency order by currency;
select 'money|allocations|' || coalesce(sum(amount), 0)::numeric(16, 2) || '|' || count(*)
from public.payment_allocations;
select 'money|reversals||' || count(*) from public.payment_reversals;
