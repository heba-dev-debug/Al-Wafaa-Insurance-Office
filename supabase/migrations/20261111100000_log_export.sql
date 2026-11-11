-- 7.6 Every export is logged (D-37, R-15): who, which report, which filters, how many rows, Excel
-- or PDF. Into A's audit_log through audit_event (action 'export'), like every other event.
-- Exporting needs the export permission (D-24); viewing a report needs reports only.

create function public.log_export(p_report text, p_format text, p_filters jsonb, p_rows integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_staff_id() is null or not public.has_permission('export') then
    return false;
  end if;
  if p_format not in ('xlsx', 'pdf') or p_report !~ '^[a-z_]{2,40}$' then
    return false;
  end if;
  perform public.audit_event(
    'export', 'report_' || p_report, null, null,
    jsonb_build_object('format', p_format, 'filters', coalesce(p_filters, '{}'::jsonb), 'rows', greatest(coalesce(p_rows, 0), 0))
  );
  return true;
end;
$$;

revoke execute on function public.log_export(text, text, jsonb, integer) from public, anon;
grant execute on function public.log_export(text, text, jsonb, integer) to authenticated;
