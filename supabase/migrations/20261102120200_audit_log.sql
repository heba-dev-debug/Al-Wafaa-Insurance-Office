-- 1.10 The audit log: every insert and update on every data table, with the values before
-- and after, who and when. Append-only: nobody updates or deletes it, not even the manager
-- (D-17). Tables join it through setup_data_table() (1.12).

create table public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id uuid,
  action text not null check (action in ('insert', 'update', 'archive', 'reveal', 'export', 'import', 'login')),
  old_data jsonb,
  new_data jsonb,
  changed_fields text[],
  reason text,
  staff_id uuid references public.staff (id),
  at timestamptz not null default now()
);

create index audit_log_record_idx on public.audit_log (table_name, record_id);
create index audit_log_at_idx on public.audit_log (at);
create index audit_log_staff_idx on public.audit_log (staff_id, at);

-- Rejects any change to a row that must never change. Fires for everyone, the owner and the
-- secret key included, which grants alone can't promise.
create function public.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% on % is not allowed: these rows never change', lower(tg_op), tg_table_name
    using errcode = 'restrict_violation';
end;
$$;

create trigger audit_log_append_only
before update or delete on public.audit_log
for each row execute function public.forbid_change();

create trigger audit_log_no_truncate
before truncate on public.audit_log
for each statement execute function public.forbid_change();

-- The general trigger (D-17). Writes one line per real change, skipping updates that only
-- touched updated_at/updated_by. Arguments name columns to hide (e.g. encrypted numbers,
-- D-28): the log says they changed, never what they were.
-- The reason comes from set_config('app.reason', …, true) in the same transaction, or from
-- archive_reason when archiving.
create function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb := to_jsonb(new);
  changed text[];
  act text;
  hidden text;
begin
  if tg_op = 'INSERT' then
    act := 'insert';
  else
    old_row := to_jsonb(old);
    select array_agg(e.key order by e.key) into changed
    from jsonb_each(new_row) as e
    where e.value is distinct from old_row -> e.key
      and e.key not in ('updated_at', 'updated_by');
    if changed is null then
      return null;
    end if;
    act := case
      when old_row ->> 'archived_at' is null and new_row ->> 'archived_at' is not null then 'archive'
      else 'update'
    end;
  end if;

  if tg_nargs > 0 then
    foreach hidden in array tg_argv loop
      if new_row ? hidden and new_row -> hidden <> 'null'::jsonb then
        new_row := jsonb_set(new_row, array[hidden], '"[hidden]"');
      end if;
      if old_row ? hidden and old_row -> hidden <> 'null'::jsonb then
        old_row := jsonb_set(old_row, array[hidden], '"[hidden]"');
      end if;
    end loop;
  end if;

  insert into public.audit_log (table_name, record_id, action, old_data, new_data, changed_fields, reason, staff_id)
  values (
    tg_table_name,
    (new_row ->> 'id')::uuid,
    act,
    old_row,
    new_row,
    changed,
    coalesce(
      nullif(current_setting('app.reason', true), ''),
      case when act = 'archive' then new_row ->> 'archive_reason' end
    ),
    public.current_staff_id()
  );
  return null;
end;
$$;

-- Events that aren't a row change: sign-ins, revealing a hidden number, exports, imports.
-- Called by other security definer functions and by the server with the secret key.
create function public.audit_event(
  p_action text,
  p_table text,
  p_record uuid default null,
  p_reason text default null,
  p_data jsonb default null,
  p_staff uuid default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (table_name, record_id, action, new_data, reason, staff_id)
  values (p_table, p_record, p_action, p_data, p_reason, coalesce(public.current_staff_id(), p_staff))
$$;

alter table public.audit_log enable row level security;

-- Read only, with the audit permission (D-17). No insert/update/delete policy at all.
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.has_permission('audit'));

revoke all on public.audit_log from anon, authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

revoke execute on function public.forbid_change(), public.audit_trigger() from public, anon, authenticated, service_role;
revoke execute on function public.audit_event(text, text, uuid, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.audit_event(text, text, uuid, text, jsonb, uuid) to service_role;
