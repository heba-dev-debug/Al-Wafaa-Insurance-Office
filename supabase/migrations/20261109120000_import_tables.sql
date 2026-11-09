-- 1.11 The Excel import's tables (D-31): one job per file, its rows as read from Excel, and
-- the saved column mappings. Read with docs/DATA-IMPORT.md and docs/DATABASE.md, "السجل والاستيراد".
--
-- Nothing here touches the real data. The rows wait in import_rows until a person has reviewed
-- them and the job is committed (8.4–8.6, functions in their own migrations).
--
-- The flow:
--   1. the server makes the job (status 'uploading'), puts the original file in the private
--      bucket «imports» at <job id>/<file>, and sets storage_path once
--   2. the browser reads the file (SheetJS) and the server sends its rows, 500 at a time,
--      raw as in Excel, while the job is still 'uploading' (8.3)
--   3. the database checks every row and sets parsed/status/issues (8.4, security definer)
--   4. staff decide what needs a person: new or merge, skip (8.5)
--   5. commit, and the reconciliation in result (8.6)
--
-- Who: the import permission (the manager has it; office staff only if given it). Everyone
-- else sees nothing, not even that a job exists: the rows hold real customer data.
--
-- The audit log: jobs and mappings are logged in full. A job's rows are a copy of the file
-- (kept as it was in the bucket, with its SHA-256), so only a person's decision on a row is
-- logged, not every row read or every check run (a file can have tens of thousands).
-- Nothing is deleted (D-16): a job given up is archived, with its rows.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  -- The original's fingerprint, so the same file isn't imported twice by mistake.
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_size integer not null check (file_size between 1 and 52428800),
  -- Inside the private bucket «imports», set once by the server after the upload.
  storage_path text,
  sheet text check (sheet is null or length(btrim(sheet)) between 1 and 100),
  -- Excel column ← field in the system (8.2).
  mapping jsonb not null default '{}' check (jsonb_typeof(mapping) = 'object'),
  status text not null default 'uploading'
    check (status in ('uploading', 'validating', 'review', 'committing', 'done', 'failed')),
  -- What Excel says: row count and money totals, read in the browser (DATA-IMPORT.md, 6).
  totals jsonb not null default '{}' check (jsonb_typeof(totals) = 'object'),
  -- The reconciliation after the commit (8.6).
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  -- created_by is who started it (DATABASE.md: started_by).
  committed_by uuid references public.staff (id),
  committed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint import_jobs_path_is_its_own check (
    storage_path is null or storage_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(xlsx|xls|csv)$')
  ),
  constraint import_jobs_commit_stamped check ((status = 'done') = (committed_at is not null and committed_by is not null))
);

create unique index import_jobs_path_key on public.import_jobs (storage_path);
create index import_jobs_sha_idx on public.import_jobs (file_sha256);
create index import_jobs_created_idx on public.import_jobs (created_at desc);

select public.setup_data_table('public.import_jobs');

create table public.import_rows (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.import_jobs (id),
  -- The row's number in the sheet, as Excel shows it, so staff can find it in the file.
  row_no integer not null check (row_no >= 1),
  -- Exactly as read from Excel. Never changed: corrections live in parsed (8.5).
  raw jsonb not null check (jsonb_typeof(raw) = 'object'),
  parsed jsonb check (parsed is null or jsonb_typeof(parsed) = 'object'),
  status text not null default 'pending'
    check (status in ('pending', 'valid', 'error', 'duplicate', 'conflict', 'excluded', 'imported')),
  -- [{field, message (Arabic), value}] (DATA-IMPORT.md, 4).
  issues jsonb not null default '[]' check (jsonb_typeof(issues) = 'array'),
  -- A person's decision: a new record, merge into an existing customer, or skip.
  resolution text check (resolution is null or resolution ~ '^(new|skip|merge:[0-9a-f-]{36})$'),
  -- What the commit made from this row: {customer_id, policy_id, receivable_id, payment_ids, …}.
  created_ids jsonb check (created_ids is null or jsonb_typeof(created_ids) = 'object'),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint import_rows_job_row_key unique (job_id, row_no)
);

create index import_rows_job_status_idx on public.import_rows (job_id, status);

create table public.column_mappings (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  -- The file's column names, trimmed, in order, joined with '|'. A file with the same columns
  -- gets this mapping offered (8.2).
  fingerprint text not null check (length(fingerprint) between 1 and 4000),
  mapping jsonb not null check (jsonb_typeof(mapping) = 'object'),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

create unique index column_mappings_fingerprint_key on public.column_mappings (fingerprint) where archived_at is null;

select public.setup_data_table('public.column_mappings');

-- import_rows by hand: the same as setup_data_table, except the audit trigger fires only when
-- a person decides something on a row (the resolution).
alter table public.import_rows enable row level security;
revoke all on public.import_rows from anon;
revoke delete, truncate on public.import_rows from authenticated, service_role;
create trigger stamp_row before insert or update on public.import_rows
  for each row execute function public.stamp_row();
create trigger audit after update on public.import_rows
  for each row when (old.resolution is distinct from new.resolution)
  execute function public.audit_trigger('raw', 'parsed');
create trigger no_delete before delete on public.import_rows
  for each row execute function public.forbid_delete();
create trigger no_truncate before truncate on public.import_rows
  for each statement execute function public.forbid_delete();

-- ---------------------------------------------------------------------------
-- Guards: what may change, and when
-- ---------------------------------------------------------------------------

-- A job's file, sheet, mapping and Excel totals are set while it's uploading; after that only
-- its status moves on (8.4–8.6), and a finished job doesn't change at all. storage_path is
-- set once. A job is given up (archived) only before it's committed.
create function public.guard_import_job()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'uploading' or new.result is not null or new.committed_at is not null then
      raise exception 'a new import starts as uploading' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if old.status = 'done' or old.archived_at is not null then
    if new is distinct from old then
      raise exception 'this import is closed' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.storage_path is not null and new.storage_path is distinct from old.storage_path then
    raise exception 'the original file stays where it was' using errcode = 'restrict_violation';
  end if;
  if new.file_name is distinct from old.file_name or new.file_sha256 is distinct from old.file_sha256
     or new.file_size is distinct from old.file_size then
    raise exception 'the file of an import doesn''t change' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'uploading'
     and (new.sheet is distinct from old.sheet or new.mapping is distinct from old.mapping
          or new.totals is distinct from old.totals) then
    raise exception 'the sheet, mapping and totals are set while uploading' using errcode = 'restrict_violation';
  end if;
  if new.archived_at is not null and old.status in ('committing', 'done') then
    raise exception 'a committed import isn''t given up' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger guard_import_job before insert or update on public.import_jobs
  for each row execute function public.guard_import_job();

-- Rows arrive only while their job is uploading. raw never changes. Nothing on a row changes
-- once its job is done or given up, or once the row itself is imported.
create function public.guard_import_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  job public.import_jobs;
begin
  select * into job from public.import_jobs where id = new.job_id;
  if tg_op = 'INSERT' then
    if job.status <> 'uploading' or job.archived_at is not null then
      raise exception 'rows are added only while the import is uploading' using errcode = 'restrict_violation';
    end if;
    if new.status <> 'pending' or new.parsed is not null or new.created_ids is not null or new.resolution is not null then
      raise exception 'a new row is pending, as read' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.job_id is distinct from old.job_id or new.row_no is distinct from old.row_no
     or new.raw is distinct from old.raw then
    raise exception 'a row stays as read from Excel' using errcode = 'restrict_violation';
  end if;
  if (job.status = 'done' or job.archived_at is not null or old.status = 'imported') and new is distinct from old then
    raise exception 'this row is closed' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger guard_import_row before insert or update on public.import_rows
  for each row execute function public.guard_import_row();

-- ---------------------------------------------------------------------------
-- The private bucket. Only on Supabase (the test database has no storage schema).
-- Like «documents»: no storage policies for staff; the server uploads and reads with the
-- secret key after checking the import permission.
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('imports', 'imports', false, 52428800, array[
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv'
    ])
    on conflict (id) do update set public = false;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS: the import permission, for everything. followup never imports.
-- ---------------------------------------------------------------------------

create policy import_jobs_select on public.import_jobs for select to authenticated
  using ((select public.has_permission('import')));
create policy import_jobs_insert on public.import_jobs for insert to authenticated
  with check ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup');
create policy import_jobs_update on public.import_jobs for update to authenticated
  using ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup');

create policy import_rows_select on public.import_rows for select to authenticated
  using ((select public.has_permission('import')));
create policy import_rows_insert on public.import_rows for insert to authenticated
  with check ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup');
create policy import_rows_update on public.import_rows for update to authenticated
  using ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup');

create policy column_mappings_select on public.column_mappings for select to authenticated
  using ((select public.has_permission('import')));
create policy column_mappings_insert on public.column_mappings for insert to authenticated
  with check ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup');
create policy column_mappings_update on public.column_mappings for update to authenticated
  using ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('import')) and (select public.staff_role()) <> 'followup');

-- ---------------------------------------------------------------------------
-- Grants. Status, parsed, issues, result and the commit stamps are set only by the
-- database's own functions (8.4–8.6), never by a request (D-36).
-- ---------------------------------------------------------------------------

revoke all on public.import_jobs, public.import_rows, public.column_mappings from anon, authenticated;

grant select on public.import_jobs, public.import_rows, public.column_mappings to authenticated;

grant insert (file_name, file_sha256, file_size, sheet, mapping, totals) on public.import_jobs to authenticated;
grant update (storage_path, sheet, mapping, totals, archived_at, archive_reason) on public.import_jobs to authenticated;

grant insert (job_id, row_no, raw) on public.import_rows to authenticated;
grant update (resolution) on public.import_rows to authenticated;

grant insert (name, fingerprint, mapping) on public.column_mappings to authenticated;
grant update (name, mapping, archived_at, archive_reason) on public.column_mappings to authenticated;

grant select, insert, update on public.import_jobs, public.import_rows, public.column_mappings to service_role;

revoke execute on function public.guard_import_job(), public.guard_import_row()
  from public, anon, authenticated, service_role;
