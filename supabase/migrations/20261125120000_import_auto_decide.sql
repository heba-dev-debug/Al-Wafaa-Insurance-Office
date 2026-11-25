-- The Excel goes in on one go: upload, and the site follows the file (25/11/2026).
--
-- The office: «الملف هو الأساس… ما يضل يطلب تأكيد السطور». After the rows are checked, every row
-- still waiting is decided here, the way the file says, so the commit runs straight away:
--   * a name that matches a customer already on the site → that customer is updated (merge);
--   * an amount that went down → the difference is a payment (pay);
--   * anything nobody can read (no name and no amount, a cell that is not a value) → left out,
--     kept in the import under «مستبعدة» with its cells, nothing lost.
-- A decision a person already took stands. Audited per row (the audit trigger on import_rows).

create function public.import_auto_decide(p_job uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  j public.import_jobs;
  merged integer;
  paid integer;
  skipped integer;
begin
  perform public.import_check_access();
  select * into j from public.import_jobs where id = p_job for update;
  if j.id is null then
    raise exception 'not_found' using errcode = 'P0001', detail = 'import not found';
  end if;
  if j.status <> 'review' or j.archived_at is not null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'decisions are taken while the import is in review';
  end if;

  update public.import_rows x set resolution = 'merge:' || (x.parsed #>> '{match,customer_id}')
  where x.job_id = p_job and x.resolution is null and x.status = 'duplicate'
    and x.parsed #>> '{match,customer_id}' ~ '^[0-9a-f-]{36}$'
    and exists (select 1 from public.customers c
                where c.id = (x.parsed #>> '{match,customer_id}')::uuid and c.archived_at is null);
  get diagnostics merged = row_count;

  update public.import_rows set resolution = 'pay'
  where job_id = p_job and resolution is null and status = 'conflict'
    and coalesce((parsed #>> '{update,delta}')::numeric, 0) < 0;
  get diagnostics paid = row_count;

  -- The rest of what import_commit_start counts as waiting.
  update public.import_rows set resolution = 'skip'
  where job_id = p_job and resolution is null
    and status in ('error', 'pending', 'conflict', 'duplicate');
  get diagnostics skipped = row_count;

  return jsonb_build_object('merged', merged, 'paid', paid, 'skipped', skipped);
end;
$$;

revoke execute on function public.import_auto_decide(uuid) from public, anon;
grant execute on function public.import_auto_decide(uuid) to authenticated, service_role;
