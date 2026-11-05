-- 1.6 License types, vehicle licenses and personal licenses (R-5).
-- Decisions: D-19 (a renewal is a new record), D-20 (state from the date), D-28 (license numbers
-- encrypted, only the last 4 readable, every reveal logged), D-38 (the vehicle is pointed at).
-- The system reminds and follows up; it doesn't verify licenses officially (R-5).
--
-- Rights: the licenses permission reads (followup included); writing needs licenses and isn't
-- followup. The full number only through reveal_license_number() with sensitive.

-- ---------------------------------------------------------------------------
-- followup reads licenses too (DATABASE.md, RLS summary: "البوالص والرخص: قراءة"), to call
-- people whose licenses run out (6.x). The rest of role_permissions is unchanged (A, 1.1).
-- ---------------------------------------------------------------------------

create or replace function public.role_permissions(p_role text)
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_role
    when 'owner' then public.all_permissions()
    when 'office' then array['customers', 'policies', 'licenses', 'finance', 'archive', 'followup', 'reports', 'sensitive']
    when 'followup' then array['followup', 'customers', 'policies', 'licenses']
    else '{}'::text[]
  end
$$;

-- ---------------------------------------------------------------------------
-- License types (settings, 4.10)
-- ---------------------------------------------------------------------------

create table public.license_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  name_norm text generated always as (public.normalize_ar(name)) stored,
  kind text not null check (kind in ('vehicle', 'personal')),
  -- The reminder steps (D-21); its foreign key comes with reminder_schedules (1.9).
  reminder_schedule_id uuid,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);
create unique index license_types_name_key on public.license_types (kind, name_norm) where archived_at is null;
select public.setup_data_table('public.license_types');

-- ---------------------------------------------------------------------------
-- Vehicle licenses (رخصة المركبة)
-- ---------------------------------------------------------------------------

create table public.vehicle_licenses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  vehicle_id uuid not null references public.vehicles (id),
  -- Optional link to the vehicle's policy; its dates stay its own (R-5).
  policy_id uuid references public.policies (id),
  -- D-28: encrypted, with a keyed hash for search and the last 4 to show. Written by set_license_number().
  number_enc bytea,
  number_hash text,
  number_last4 text check (number_last4 is null or number_last4 ~ '^[0-9A-Z]{1,4}$'),
  issued_on date,
  expires_on date not null,
  status text not null default 'active' check (status in ('draft', 'active', 'awaiting_renewal', 'renewed', 'cancelled')),
  renewed_from_id uuid references public.vehicle_licenses (id),
  cancel_reason text,
  responsible_staff_id uuid references public.staff (id),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint vehicle_licenses_dates check (issued_on is null or issued_on <= expires_on),
  constraint vehicle_licenses_cancel_has_reason check (status <> 'cancelled' or length(btrim(coalesce(cancel_reason, ''))) > 0),
  constraint vehicle_licenses_not_renewed_from_self check (renewed_from_id is null or renewed_from_id <> id)
);
-- One live license per vehicle; a license is renewed only once (D-19).
create unique index vehicle_licenses_one_live on public.vehicle_licenses (vehicle_id)
  where status in ('draft', 'active', 'awaiting_renewal') and archived_at is null;
create unique index vehicle_licenses_renewed_once on public.vehicle_licenses (renewed_from_id) where renewed_from_id is not null;
create index vehicle_licenses_expires_idx on public.vehicle_licenses (expires_on) where status = 'active' and archived_at is null;
create index vehicle_licenses_customer_idx on public.vehicle_licenses (customer_id) where archived_at is null;
create index vehicle_licenses_hash_idx on public.vehicle_licenses (number_hash) where number_hash is not null;

-- ---------------------------------------------------------------------------
-- Personal licenses (رخصة قيادة وغيرها)
-- ---------------------------------------------------------------------------

create table public.personal_licenses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  type_id uuid not null references public.license_types (id),
  -- The class, e.g. «B» or «C1» for driving.
  category text check (category is null or length(category) <= 20),
  number_enc bytea,
  number_hash text,
  number_last4 text check (number_last4 is null or number_last4 ~ '^[0-9A-Z]{1,4}$'),
  issued_on date,
  expires_on date not null,
  status text not null default 'active' check (status in ('draft', 'active', 'awaiting_renewal', 'renewed', 'cancelled')),
  renewed_from_id uuid references public.personal_licenses (id),
  cancel_reason text,
  responsible_staff_id uuid references public.staff (id),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint personal_licenses_dates check (issued_on is null or issued_on <= expires_on),
  constraint personal_licenses_cancel_has_reason check (status <> 'cancelled' or length(btrim(coalesce(cancel_reason, ''))) > 0),
  constraint personal_licenses_not_renewed_from_self check (renewed_from_id is null or renewed_from_id <> id)
);
create unique index personal_licenses_renewed_once on public.personal_licenses (renewed_from_id) where renewed_from_id is not null;
create index personal_licenses_expires_idx on public.personal_licenses (expires_on) where status = 'active' and archived_at is null;
create index personal_licenses_customer_idx on public.personal_licenses (customer_id) where archived_at is null;
create index personal_licenses_hash_idx on public.personal_licenses (number_hash) where number_hash is not null;

-- ---------------------------------------------------------------------------
-- Checks across tables, for both kinds
-- ---------------------------------------------------------------------------

create function public.check_license()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
  v_kind text;
  is_vehicle boolean := tg_table_name = 'vehicle_licenses';
  n jsonb := to_jsonb(new);
begin
  if is_vehicle then
    select v.customer_id into v_owner from public.vehicles v where v.id = (n ->> 'vehicle_id')::uuid;
    if v_owner is distinct from new.customer_id then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the vehicle belongs to another customer';
    end if;
    if n ->> 'policy_id' is not null then
      if not exists (
        select 1 from public.policies p
        where p.id = (n ->> 'policy_id')::uuid and p.customer_id = new.customer_id
          and p.vehicle_id = (n ->> 'vehicle_id')::uuid
      ) then
        raise exception 'invalid_input' using errcode = 'P0001', detail = 'the policy is for another customer or vehicle';
      end if;
    end if;
  else
    select t.kind into v_kind from public.license_types t where t.id = (n ->> 'type_id')::uuid;
    if v_kind is distinct from 'personal' then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'this license type is not a personal license';
    end if;
  end if;

  -- "مجددة" only through the new license that points back (D-19); renewed and cancelled are final.
  if new.status = 'renewed' and (tg_op = 'INSERT' or old.status <> 'renewed') then
    if is_vehicle and not exists (select 1 from public.vehicle_licenses x where x.renewed_from_id = new.id)
       or not is_vehicle and not exists (select 1 from public.personal_licenses x where x.renewed_from_id = new.id) then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'a license is renewed only by adding its new license';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status in ('renewed', 'cancelled') and new.status is distinct from old.status then
    raise exception 'invalid_input' using errcode = 'P0001', detail = format('a %s license stays %s', old.status, old.status);
  end if;
  return new;
end;
$$;

create trigger check_license before insert or update on public.vehicle_licenses
  for each row execute function public.check_license();
create trigger check_license before insert or update on public.personal_licenses
  for each row execute function public.check_license();

-- The audit log never stores the numbers, only that they changed.
select public.setup_data_table('public.vehicle_licenses', array['number_enc', 'number_hash']);
select public.setup_data_table('public.personal_licenses', array['number_enc', 'number_hash']);

-- ---------------------------------------------------------------------------
-- License numbers (D-28)
-- ---------------------------------------------------------------------------

-- Save or replace a license number. The only way numbers are written.
create function public.set_license_number(p_kind text, p_id uuid, p_number text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  n text := public.normalize_identity(p_number);
  done integer;
begin
  if not public.has_permission('licenses') or public.staff_role() = 'followup' then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'not allowed to change license numbers';
  end if;
  if n is null or length(n) < 3 or length(n) > 30 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'invalid license number';
  end if;
  if p_kind = 'vehicle' then
    update public.vehicle_licenses
       set number_enc = extensions.pgp_sym_encrypt(n, public.identity_key()),
           number_hash = public.identity_hash(n), number_last4 = right(n, 4)
     where id = p_id and archived_at is null;
  elsif p_kind = 'personal' then
    update public.personal_licenses
       set number_enc = extensions.pgp_sym_encrypt(n, public.identity_key()),
           number_hash = public.identity_hash(n), number_last4 = right(n, 4)
     where id = p_id and archived_at is null;
  else
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'kind is vehicle or personal';
  end if;
  get diagnostics done = row_count;
  return done = 1;
end;
$$;

-- The full number for staff with sensitive. Logged, refused ones too, so it returns instead of
-- raising (like reveal_identity): {ok, number} · {ok:false, code:'forbidden'|'not_found'}.
create function public.reveal_license_number(p_kind text, p_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  enc bytea;
  tbl text := case p_kind when 'vehicle' then 'vehicle_licenses' when 'personal' then 'personal_licenses' end;
begin
  if public.current_staff_id() is null or tbl is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not public.has_permission('sensitive') or not public.has_permission('licenses') then
    perform public.audit_event('reveal', tbl, p_id, 'refused: no sensitive permission');
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_kind = 'vehicle' then
    select l.number_enc into enc from public.vehicle_licenses l where l.id = p_id and l.archived_at is null;
  else
    select l.number_enc into enc from public.personal_licenses l where l.id = p_id and l.archived_at is null;
  end if;
  if enc is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform public.audit_event('reveal', tbl, p_id);
  return jsonb_build_object('ok', true, 'number', extensions.pgp_sym_decrypt(enc, public.identity_key()));
end;
$$;

-- ---------------------------------------------------------------------------
-- The state people see (D-20)
-- ---------------------------------------------------------------------------

create view public.vehicle_licenses_with_state with (security_invoker = true) as
select
  l.id, l.customer_id, l.vehicle_id, l.policy_id, l.number_last4, l.issued_on, l.expires_on, l.status,
  l.renewed_from_id, l.cancel_reason, l.responsible_staff_id, l.notes, l.created_at, l.created_by,
  l.updated_at, l.updated_by, l.archived_at, l.archived_by, l.archive_reason,
  case
    when l.status <> 'active' then l.status
    when l.expires_on < public.today_hebron() then 'expired'
    when l.expires_on <= public.today_hebron() + 7 then 'expiring'
    else 'active'
  end as state,
  (l.expires_on - public.today_hebron()) as days_left
from public.vehicle_licenses l;

create view public.personal_licenses_with_state with (security_invoker = true) as
select
  l.id, l.customer_id, l.type_id, l.category, l.number_last4, l.issued_on, l.expires_on, l.status,
  l.renewed_from_id, l.cancel_reason, l.responsible_staff_id, l.notes, l.created_at, l.created_by,
  l.updated_at, l.updated_by, l.archived_at, l.archived_by, l.archive_reason,
  case
    when l.status <> 'active' then l.status
    when l.expires_on < public.today_hebron() then 'expired'
    when l.expires_on <= public.today_hebron() + 7 then 'expiring'
    else 'active'
  end as state,
  (l.expires_on - public.today_hebron()) as days_left
from public.personal_licenses l;

-- ---------------------------------------------------------------------------
-- Foreign keys A's paper_refs and documents were waiting for
-- ---------------------------------------------------------------------------

-- Nothing could point at a license before these tables existed; if something does, the push stops here
-- (paper_refs needs exactly one link per row, so a link isn't cleared silently).
alter table public.paper_refs
  add constraint paper_refs_vehicle_license_fk foreign key (vehicle_license_id) references public.vehicle_licenses (id),
  add constraint paper_refs_personal_license_fk foreign key (personal_license_id) references public.personal_licenses (id);
alter table public.documents
  add constraint documents_vehicle_license_fk foreign key (vehicle_license_id) references public.vehicle_licenses (id),
  add constraint documents_personal_license_fk foreign key (personal_license_id) references public.personal_licenses (id);

-- ---------------------------------------------------------------------------
-- RLS (once per query)
-- ---------------------------------------------------------------------------

create policy license_types_select on public.license_types for select to authenticated
  using ((select public.current_staff_id()) is not null);
create policy license_types_insert on public.license_types for insert to authenticated
  with check ((select public.has_permission('settings')));
create policy license_types_update on public.license_types for update to authenticated
  using ((select public.has_permission('settings'))) with check ((select public.has_permission('settings')));

create policy vehicle_licenses_select on public.vehicle_licenses for select to authenticated
  using ((select public.has_permission('licenses')));
create policy vehicle_licenses_insert on public.vehicle_licenses for insert to authenticated
  with check ((select public.has_permission('licenses')) and (select public.staff_role()) <> 'followup');
create policy vehicle_licenses_update on public.vehicle_licenses for update to authenticated
  using ((select public.has_permission('licenses')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('licenses')) and (select public.staff_role()) <> 'followup');

create policy personal_licenses_select on public.personal_licenses for select to authenticated
  using ((select public.has_permission('licenses')));
create policy personal_licenses_insert on public.personal_licenses for insert to authenticated
  with check ((select public.has_permission('licenses')) and (select public.staff_role()) <> 'followup');
create policy personal_licenses_update on public.personal_licenses for update to authenticated
  using ((select public.has_permission('licenses')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('licenses')) and (select public.staff_role()) <> 'followup');

-- ---------------------------------------------------------------------------
-- Grants: never the encrypted number or its hash
-- ---------------------------------------------------------------------------

revoke all on public.license_types, public.vehicle_licenses, public.personal_licenses,
  public.vehicle_licenses_with_state, public.personal_licenses_with_state from anon, authenticated;

grant select on public.license_types, public.vehicle_licenses_with_state, public.personal_licenses_with_state to authenticated;
grant insert (name, kind, reminder_schedule_id, is_active, sort_order) on public.license_types to authenticated;
grant update (name, kind, reminder_schedule_id, is_active, sort_order, archived_at, archive_reason)
  on public.license_types to authenticated;

grant select (id, customer_id, vehicle_id, policy_id, number_last4, issued_on, expires_on, status, renewed_from_id,
              cancel_reason, responsible_staff_id, notes, created_at, created_by, updated_at, updated_by,
              archived_at, archived_by, archive_reason)
  on public.vehicle_licenses to authenticated;
grant insert (customer_id, vehicle_id, policy_id, issued_on, expires_on, status, responsible_staff_id, notes)
  on public.vehicle_licenses to authenticated;
grant update (policy_id, issued_on, expires_on, status, cancel_reason, responsible_staff_id, notes, archived_at, archive_reason)
  on public.vehicle_licenses to authenticated;

grant select (id, customer_id, type_id, category, number_last4, issued_on, expires_on, status, renewed_from_id,
              cancel_reason, responsible_staff_id, notes, created_at, created_by, updated_at, updated_by,
              archived_at, archived_by, archive_reason)
  on public.personal_licenses to authenticated;
grant insert (customer_id, type_id, category, issued_on, expires_on, status, responsible_staff_id, notes)
  on public.personal_licenses to authenticated;
grant update (type_id, category, issued_on, expires_on, status, cancel_reason, responsible_staff_id, notes, archived_at, archive_reason)
  on public.personal_licenses to authenticated;

grant select, insert, update on public.license_types, public.vehicle_licenses, public.personal_licenses to service_role;
grant select on public.vehicle_licenses_with_state, public.personal_licenses_with_state to service_role;

revoke execute on function
  public.check_license(),
  public.set_license_number(text, uuid, text),
  public.reveal_license_number(text, uuid)
from public, anon, authenticated, service_role;
grant execute on function public.set_license_number(text, uuid, text), public.reveal_license_number(text, uuid)
  to authenticated, service_role;
