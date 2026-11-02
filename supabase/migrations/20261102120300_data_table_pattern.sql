-- 1.12 Archive instead of delete (D-16), and the one call every data table makes.
--
-- Every new data table, in its own migration, right after `create table`:
--
--   select public.setup_data_table('public.customers');
--   select public.setup_data_table('public.customer_identities', array['number_enc', 'number_hash']);
--
-- It checks the standard columns are there (docs/DATABASE.md, principle 1), turns on RLS,
-- takes away delete, and adds the triggers: who and when, the audit log (hiding the columns
-- named in the second argument), and no delete. The table's own RLS policies and grants
-- still go in its migration.

-- created_* and updated_* are always set here, never trusted from the request. The server
-- with the secret key (no signed-in staff) may name the staff member it acts for.
create function public.stamp_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  n jsonb := to_jsonb(new);
  o jsonb;
  stamps jsonb;
begin
  if tg_op = 'INSERT' then
    stamps := jsonb_build_object(
      'created_at', now(),
      'created_by', coalesce(me::text, n ->> 'created_by'),
      'updated_at', null,
      'updated_by', null
    );
    if n ->> 'archived_at' is not null then
      stamps := stamps || jsonb_build_object('archived_at', now(), 'archived_by', coalesce(me::text, n ->> 'archived_by'));
    end if;
  else
    o := to_jsonb(old);
    stamps := jsonb_build_object(
      'created_at', o -> 'created_at',
      'created_by', o -> 'created_by',
      'updated_at', now(),
      'updated_by', coalesce(me::text, n ->> 'updated_by')
    );
    if o ->> 'archived_at' is null and n ->> 'archived_at' is not null then
      stamps := stamps || jsonb_build_object('archived_at', now(), 'archived_by', coalesce(me::text, n ->> 'archived_by'));
    elsif o ->> 'archived_at' is not null and n ->> 'archived_at' is not null then
      -- Already archived: when, by whom and why stay as they were.
      stamps := stamps || jsonb_build_object(
        'archived_at', o -> 'archived_at', 'archived_by', o -> 'archived_by', 'archive_reason', o -> 'archive_reason'
      );
    elsif o ->> 'archived_at' is not null then
      -- Brought back from the archive (the audit log keeps the old reason).
      stamps := stamps || jsonb_build_object('archived_by', null, 'archive_reason', null);
    end if;
  end if;
  -- Keys the table doesn't have are ignored, so one function serves every table.
  new := jsonb_populate_record(new, stamps);
  return new;
end;
$$;

create function public.forbid_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'delete on % is not allowed: archive the record instead (D-16)', tg_table_name
    using errcode = 'restrict_violation';
end;
$$;

create function public.setup_data_table(p_table regclass, p_hidden text[] default '{}')
returns void
language plpgsql
set search_path = ''
as $$
declare
  cols text[];
  missing text[];
  rel text;
  hidden_args text;
begin
  select array_agg(a.attname::text) into cols
  from pg_catalog.pg_attribute a
  where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped;

  select array_agg(c) into missing
  from unnest(array['id', 'created_at', 'created_by', 'updated_at', 'updated_by']) as c
  where not (c = any (cols));
  if 'archived_at' = any (cols) then
    select coalesce(missing, '{}') || array_agg(c) into missing
    from unnest(array['archived_by', 'archive_reason']) as c
    where not (c = any (cols));
  end if;
  if missing is not null and cardinality(missing) > 0 then
    raise exception '% is missing standard columns: %', p_table, array_to_string(missing, ', ');
  end if;
  if not (p_hidden <@ cols) then
    raise exception '% has no column named in %', p_table, p_hidden;
  end if;

  select c.relname into rel from pg_catalog.pg_class c where c.oid = p_table;
  select coalesce(string_agg(quote_literal(h), ', '), '') into hidden_args from unnest(p_hidden) as h;

  execute format('alter table %s enable row level security', p_table);
  execute format('revoke delete, truncate on %s from anon, authenticated, service_role', p_table);
  execute format('revoke all on %s from anon', p_table);
  execute format('create trigger stamp_row before insert or update on %s for each row execute function public.stamp_row()', p_table);
  execute format('create trigger audit after insert or update on %s for each row execute function public.audit_trigger(%s)', p_table, hidden_args);
  execute format('create trigger no_delete before delete on %s for each row execute function public.forbid_delete()', p_table);
  execute format('create trigger no_truncate before truncate on %s for each statement execute function public.forbid_delete()', p_table);
  if 'archived_at' = any (cols) then
    execute format(
      'alter table %s add constraint %I check (archived_at is null or length(btrim(coalesce(archive_reason, %L))) > 0)',
      p_table, rel || '_archive_needs_reason', ''
    );
  end if;
end;
$$;

-- Archive one record, with its reason (D-16). Runs as the caller, so the table's RLS
-- decides who may. Returns false when it wasn't found, wasn't allowed, or was already archived.
create function public.archive_record(p_table regclass, p_id uuid, p_reason text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  done integer;
begin
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'an archive reason is required' using errcode = 'check_violation';
  end if;
  execute format('update %s set archived_at = now(), archive_reason = $1 where id = $2 and archived_at is null', p_table)
    using btrim(p_reason), p_id;
  get diagnostics done = row_count;
  return done = 1;
end;
$$;

-- The tables from 1.1 join the pattern.
select public.setup_data_table('public.staff');
select public.setup_data_table('public.office_settings');

revoke execute on function public.stamp_row(), public.forbid_delete(), public.setup_data_table(regclass, text[])
  from public, anon, authenticated, service_role;
revoke execute on function public.archive_record(regclass, uuid, text) from public, anon;
grant execute on function public.archive_record(regclass, uuid, text) to authenticated, service_role;
