-- 1.4 Vehicles and properties, each written once and pointed at by policies and licenses (D-38).
-- Decisions: D-16 (archive), D-34 (plates normalized for search). R-3 in REQUIREMENTS.md.
-- Same rights as customers: followup reads; office and owner read and write.

-- ---------------------------------------------------------------------------
-- Vehicles
-- ---------------------------------------------------------------------------

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  -- The owner. Changes when the car is sold; the audit log keeps who had it before.
  customer_id uuid not null references public.customers (id),
  -- As written on the plate («7-4521-95»), and digits only for search («7452195»).
  plate text not null check (length(btrim(plate)) between 2 and 20),
  plate_norm text generated always as (public.normalize_plate(plate)) stored,
  make text check (make is null or length(make) <= 60),
  model text check (model is null or length(model) <= 60),
  year integer check (year is null or year between 1950 and 2100),
  chassis_no text check (chassis_no is null or chassis_no ~ '^[A-Z0-9]{5,25}$'),
  notes text check (notes is null or length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint vehicles_plate_has_digits check (plate_norm is not null)
);

-- One active car per plate and per chassis number: the same car is never written twice (D-38).
create unique index vehicles_plate_key on public.vehicles (plate_norm) where archived_at is null;
create unique index vehicles_chassis_key on public.vehicles (chassis_no) where chassis_no is not null and archived_at is null;
create index vehicles_customer_idx on public.vehicles (customer_id) where archived_at is null;
-- Part of a plate finds it too (search, 7.1).
create index vehicles_plate_trgm on public.vehicles using gin (plate_norm extensions.gin_trgm_ops);

-- Chassis numbers in one form: capitals, no spaces or dashes.
create function public.tidy_vehicle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.chassis_no := nullif(upper(regexp_replace(coalesce(new.chassis_no, ''), '[^0-9A-Za-z]', '', 'g')), '');
  new.plate := btrim(regexp_replace(new.plate, '\s+', ' ', 'g'));
  return new;
end;
$$;

create trigger tidy_vehicle before insert or update on public.vehicles
  for each row execute function public.tidy_vehicle();

select public.setup_data_table('public.vehicles');

-- ---------------------------------------------------------------------------
-- Properties
-- ---------------------------------------------------------------------------

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  kind text not null check (kind in ('house', 'apartment', 'shop', 'building', 'land', 'warehouse', 'other')),
  address text check (address is null or length(address) <= 300),
  area text check (area is null or length(area) <= 100),
  description text check (description is null or length(description) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  -- Somewhere to find it: an address, an area, or both (R-3).
  constraint properties_has_place check (length(btrim(coalesce(address, '') || coalesce(area, ''))) > 0)
);

create index properties_customer_idx on public.properties (customer_id) where archived_at is null;

select public.setup_data_table('public.properties');

-- ---------------------------------------------------------------------------
-- RLS: like customers
-- ---------------------------------------------------------------------------

create policy vehicles_select on public.vehicles for select to authenticated
  using (public.has_permission('customers'));
create policy vehicles_insert on public.vehicles for insert to authenticated
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');
create policy vehicles_update on public.vehicles for update to authenticated
  using (public.has_permission('customers') and public.staff_role() <> 'followup')
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');

create policy properties_select on public.properties for select to authenticated
  using (public.has_permission('customers'));
create policy properties_insert on public.properties for insert to authenticated
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');
create policy properties_update on public.properties for update to authenticated
  using (public.has_permission('customers') and public.staff_role() <> 'followup')
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.vehicles, public.properties from anon, authenticated;

grant select on public.vehicles, public.properties to authenticated;
grant insert (customer_id, plate, make, model, year, chassis_no, notes) on public.vehicles to authenticated;
grant update (customer_id, plate, make, model, year, chassis_no, notes, archived_at, archive_reason)
  on public.vehicles to authenticated;
grant insert (customer_id, kind, address, area, description) on public.properties to authenticated;
grant update (customer_id, kind, address, area, description, archived_at, archive_reason)
  on public.properties to authenticated;

grant select, insert, update on public.vehicles, public.properties to service_role;

revoke execute on function public.tidy_vehicle() from public, anon, authenticated, service_role;
