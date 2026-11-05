-- 5.7 Attachments (D-30): who may attach a file to a record, and saving the file's row once
-- the server has put it in the private bucket. Read with docs/DATABASE.md, "الأرشيف والملفات".
--
-- The flow (lib/actions/archive.ts, uploadDocument):
--   1. can_attach(kind, id): may this person attach to this record? (asked as the person)
--   2. the server uploads the file with the secret key to documents/<kind>/<id>/<uuid>.<ext>
--   3. add_document(...): saves the row, checking everything again (asked as the person, so
--      created_by and the audit log name them)
-- Opening is a 5-minute signed link made by the server after the person's own read of the row
-- passed RLS (documents_select, 1.8). "Deleting" is archiving (D-16); the file stays 90 days.
--
-- Who may attach: whoever may see the record (may_see_linked, 1.8), except followup, who only reads.
-- The record must exist and not be archived.

create function public.can_attach(p_kind text, p_id uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  tbl text := case p_kind
    when 'customer' then 'public.customers'
    when 'policy' then 'public.policies'
    when 'vehicle_license' then 'public.vehicle_licenses'
    when 'personal_license' then 'public.personal_licenses'
    when 'receivable' then 'public.receivables'
    when 'payment' then 'public.payments'
    when 'paper_ref' then 'public.paper_refs'
  end;
  found_it boolean;
begin
  if tbl is null or p_id is null or public.current_staff_id() is null or public.staff_role() = 'followup' then
    return false;
  end if;
  if not public.may_see_linked(
    case when p_kind = 'customer' then p_id end,
    case when p_kind = 'policy' then p_id end,
    case when p_kind = 'vehicle_license' then p_id end,
    case when p_kind = 'personal_license' then p_id end,
    case when p_kind = 'receivable' then p_id end,
    case when p_kind = 'payment' then p_id end,
    case when p_kind = 'paper_ref' then p_id end
  ) then
    return false;
  end if;
  -- Policies and licenses arrive with 1.5 and 1.6; until then nothing is attached to them.
  if to_regclass(tbl) is null then
    return false;
  end if;
  -- Payments are never archived (D-15); everything else must still be in use.
  if p_kind = 'payment' then
    execute format('select exists (select 1 from %s where id = $1)', tbl) into found_it using p_id;
  else
    execute format('select exists (select 1 from %s where id = $1 and archived_at is null)', tbl) into found_it using p_id;
  end if;
  return found_it;
end;
$$;

-- The row for a file the server has just uploaded. The path must be the one the server makes
-- for this record (<kind>/<id>/<uuid>.<ext>), so a row can't point at another record's file.
create function public.add_document(
  p_kind text,
  p_id uuid,
  p_storage_path text,
  p_file_name text,
  p_mime text,
  p_size integer
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  did uuid;
begin
  if not public.can_attach(p_kind, p_id) then
    raise exception 'forbidden' using errcode = 'P0001', detail = format('may not attach to %s %s', p_kind, p_id);
  end if;
  if p_storage_path is null
     or p_storage_path !~ ('^' || p_kind || '/' || p_id::text || '/[0-9a-f-]{36}\.(webp|jpg|png|pdf)$') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the storage path doesn''t belong to this record';
  end if;
  if p_mime not in ('image/webp', 'image/jpeg', 'image/png', 'application/pdf') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('file type %s', p_mime);
  end if;
  if p_size is null or p_size < 1 or p_size > 10485760 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'files are 1 byte to 10 MB';
  end if;
  if length(btrim(coalesce(p_file_name, ''))) = 0 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the file needs a name';
  end if;

  insert into public.documents (
    storage_path, file_name, mime, size_bytes,
    customer_id, policy_id, vehicle_license_id, personal_license_id, receivable_id, payment_id, paper_ref_id
  ) values (
    p_storage_path, left(btrim(p_file_name), 200), p_mime, p_size,
    case when p_kind = 'customer' then p_id end,
    case when p_kind = 'policy' then p_id end,
    case when p_kind = 'vehicle_license' then p_id end,
    case when p_kind = 'personal_license' then p_id end,
    case when p_kind = 'receivable' then p_id end,
    case when p_kind = 'payment' then p_id end,
    case when p_kind = 'paper_ref' then p_id end
  )
  returning id into did;
  return did;
end;
$$;

-- A record's files, newest first, with who added them. Security invoker: documents_select decides.
create function public.document_list(p_kind text, p_id uuid)
returns table (
  id uuid,
  file_name text,
  mime text,
  size_bytes integer,
  created_at timestamptz,
  created_by_name text
)
language sql stable security invoker
set search_path = ''
as $$
  select d.id, d.file_name, d.mime, d.size_bytes, d.created_at, public.staff_name(d.created_by)
  from public.documents d
  where d.archived_at is null
    and case p_kind
      when 'customer' then d.customer_id
      when 'policy' then d.policy_id
      when 'vehicle_license' then d.vehicle_license_id
      when 'personal_license' then d.personal_license_id
      when 'receivable' then d.receivable_id
      when 'payment' then d.payment_id
      when 'paper_ref' then d.paper_ref_id
    end = p_id
  order by d.created_at desc
  limit 200
$$;

revoke execute on function
  public.can_attach(text, uuid),
  public.add_document(text, uuid, text, text, text, integer),
  public.document_list(text, uuid)
from public, anon, service_role;

grant execute on function
  public.can_attach(text, uuid),
  public.add_document(text, uuid, text, text, text, integer),
  public.document_list(text, uuid)
to authenticated;
