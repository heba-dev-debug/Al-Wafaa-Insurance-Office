-- One click for the rows nobody can decide now (24/11/2026).
--
-- The office's ledger always has a few dozen rows with no name, a phone that isn't one, or an
-- amount that isn't a number. Every one of them had to be left out by hand before the commit,
-- and until then nothing entered the system, so the search found nobody. This leaves out every
-- row of the import that still waits for a decision, in one go. The rows stay in the import
-- under «مستبعدة», with their cells, for a person to add by hand later. Audited per row
-- (the audit trigger on import_rows).

create function public.import_skip_waiting(p_job uuid)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  j public.import_jobs;
  n integer;
begin
  perform public.import_check_access();
  select * into j from public.import_jobs where id = p_job for update;
  if j.id is null then
    raise exception 'not_found' using errcode = 'P0001', detail = 'import not found';
  end if;
  if j.status <> 'review' or j.archived_at is not null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'decisions are taken while the import is in review';
  end if;
  -- The same rows import_commit_start counts as waiting.
  update public.import_rows set resolution = 'skip'
  where job_id = p_job and resolution is null
    and status in ('error', 'pending', 'conflict', 'duplicate');
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.import_skip_waiting(uuid) from public, anon;
grant execute on function public.import_skip_waiting(uuid) to authenticated, service_role;
