-- 1.5 Insurance companies, insurance types and policies (R-4).
-- Decisions: D-15 (money numeric, nothing "remaining" stored), D-19 (a renewal is a new policy),
-- D-20 (status: saved by a staff action, or worked out from the date), D-38 (vehicles and
-- properties are pointed at, never copied).
--
-- Rights: everyone signed in reads the lists; settings edits them (4.10). Policies: the policies
-- permission reads them (followup included); writing needs policies and isn't followup.

-- ---------------------------------------------------------------------------
-- Lists kept in settings (4.10)
-- ---------------------------------------------------------------------------

create table public.insurance_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  name_norm text generated always as (public.normalize_ar(name)) stored,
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
create unique index insurance_companies_name_key on public.insurance_companies (name_norm) where archived_at is null;
select public.setup_data_table('public.insurance_companies');

create table public.insurance_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  name_norm text generated always as (public.normalize_ar(name)) stored,
  -- What the policy covers: a vehicle, a property, or neither (health, travel…).
  subject text not null check (subject in ('vehicle', 'property', 'none')),
  -- The reminder steps for this type (D-21); its foreign key comes with reminder_schedules (1.9).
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
create unique index insurance_types_name_key on public.insurance_types (name_norm) where archived_at is null;
select public.setup_data_table('public.insurance_types');

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

create table public.policies (
  id uuid primary key default gen_random_uuid(),
  -- The insurer's policy number, as written; number_norm for search and duplicates.
  number text not null check (length(btrim(number)) between 1 and 60),
  number_norm text generated always as (upper(regexp_replace(number, '[^0-9A-Za-z]', '', 'g'))) stored,
  customer_id uuid not null references public.customers (id),
  type_id uuid not null references public.insurance_types (id),
  company_id uuid not null references public.insurance_companies (id),
  vehicle_id uuid references public.vehicles (id),
  property_id uuid references public.properties (id),
  issued_on date,
  starts_on date not null,
  expires_on date not null,
  sum_insured numeric(14, 2) check (sum_insured is null or sum_insured >= 0),
  premium numeric(14, 2) not null check (premium >= 0),
  currency char(3) not null default 'ILS' check (currency in ('ILS', 'JOD', 'USD')),
  -- Saved by a staff action (D-20). "ساري / قرّب / منتهي" are worked out in policies_with_state.
  status text not null default 'active' check (status in ('draft', 'active', 'awaiting_renewal', 'renewed', 'cancelled')),
  renewed_from_id uuid references public.policies (id),
  cancel_reason text,
  referral_source_id uuid references public.referral_sources (id),
  responsible_staff_id uuid references public.staff (id),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint policies_dates check (expires_on > starts_on and (issued_on is null or issued_on <= expires_on)),
  constraint policies_cancel_has_reason check (status <> 'cancelled' or length(btrim(coalesce(cancel_reason, ''))) > 0),
  constraint policies_not_renewed_from_self check (renewed_from_id is null or renewed_from_id <> id),
  constraint policies_one_subject check (vehicle_id is null or property_id is null)
);

-- One live policy per number at one company; and a policy is renewed only once (D-19).
create unique index policies_live_number_key on public.policies (company_id, number_norm)
  where status in ('draft', 'active', 'awaiting_renewal') and archived_at is null;
create unique index policies_renewed_once on public.policies (renewed_from_id) where renewed_from_id is not null;
create index policies_expires_idx on public.policies (expires_on) where status = 'active' and archived_at is null;
create index policies_customer_idx on public.policies (customer_id) where archived_at is null;
create index policies_number_idx on public.policies (number_norm);
create index policies_vehicle_idx on public.policies (vehicle_id) where vehicle_id is not null;

-- The checks that need other tables: the subject matches the type and belongs to the customer,
-- and a renewed or cancelled policy is final (D-19, D-20).
create function public.check_policy()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  subj text;
  v_owner uuid;
begin
  select t.subject into subj from public.insurance_types t where t.id = new.type_id;
  if subj = 'vehicle' and new.vehicle_id is null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'this insurance type needs a vehicle';
  elsif subj = 'property' and new.property_id is null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'this insurance type needs a property';
  elsif subj = 'none' and (new.vehicle_id is not null or new.property_id is not null) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'this insurance type has no vehicle or property';
  end if;

  if new.vehicle_id is not null then
    select v.customer_id into v_owner from public.vehicles v where v.id = new.vehicle_id;
    if v_owner is distinct from new.customer_id then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the vehicle belongs to another customer';
    end if;
  end if;
  if new.property_id is not null then
    select p.customer_id into v_owner from public.properties p where p.id = new.property_id;
    if v_owner is distinct from new.customer_id then
      raise exception 'invalid_input' using errcode = 'P0001', detail = 'the property belongs to another customer';
    end if;
  end if;

  -- "مجددة" only through a new policy that points back at this one (D-19), never by hand.
  if new.status = 'renewed' and (tg_op = 'INSERT' or old.status <> 'renewed')
     and not exists (select 1 from public.policies n where n.renewed_from_id = new.id) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a policy is renewed only by adding its new policy';
  end if;

  if tg_op = 'UPDATE' and old.status in ('renewed', 'cancelled') and new.status is distinct from old.status then
    raise exception 'invalid_input' using errcode = 'P0001',
      detail = format('a %s policy stays %s', old.status, old.status);
  end if;
  return new;
end;
$$;

create trigger check_policy before insert or update on public.policies
  for each row execute function public.check_policy();

select public.setup_data_table('public.policies');

-- ---------------------------------------------------------------------------
-- The state people see (D-20): saved status, plus "قرّبت / منتهية" from the date
-- ---------------------------------------------------------------------------

create view public.policies_with_state with (security_invoker = true) as
select
  p.*,
  case
    when p.status <> 'active' then p.status
    when p.expires_on < public.today_hebron() then 'expired'
    when p.expires_on <= public.today_hebron() + 7 then 'expiring'
    else 'active'
  end as state,
  (p.expires_on - public.today_hebron()) as days_left
from public.policies p;

-- ---------------------------------------------------------------------------
-- Foreign keys A's tables were waiting for (Issue #40)
-- ---------------------------------------------------------------------------

alter table public.receivables add constraint receivables_policy_fk foreign key (policy_id) references public.policies (id);
alter table public.paper_refs add constraint paper_refs_policy_fk foreign key (policy_id) references public.policies (id);
alter table public.documents add constraint documents_policy_fk foreign key (policy_id) references public.policies (id);

-- ---------------------------------------------------------------------------
-- RLS (once per query: (select …), see 20261103160000)
-- ---------------------------------------------------------------------------

create policy insurance_companies_select on public.insurance_companies for select to authenticated
  using ((select public.current_staff_id()) is not null);
create policy insurance_companies_insert on public.insurance_companies for insert to authenticated
  with check ((select public.has_permission('settings')));
create policy insurance_companies_update on public.insurance_companies for update to authenticated
  using ((select public.has_permission('settings'))) with check ((select public.has_permission('settings')));

create policy insurance_types_select on public.insurance_types for select to authenticated
  using ((select public.current_staff_id()) is not null);
create policy insurance_types_insert on public.insurance_types for insert to authenticated
  with check ((select public.has_permission('settings')));
create policy insurance_types_update on public.insurance_types for update to authenticated
  using ((select public.has_permission('settings'))) with check ((select public.has_permission('settings')));

create policy policies_select on public.policies for select to authenticated
  using ((select public.has_permission('policies')));
create policy policies_insert on public.policies for insert to authenticated
  with check ((select public.has_permission('policies')) and (select public.staff_role()) <> 'followup');
create policy policies_update on public.policies for update to authenticated
  using ((select public.has_permission('policies')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('policies')) and (select public.staff_role()) <> 'followup');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.insurance_companies, public.insurance_types, public.policies, public.policies_with_state
  from anon, authenticated;

grant select on public.insurance_companies, public.insurance_types, public.policies, public.policies_with_state to authenticated;
grant insert (name, is_active, sort_order) on public.insurance_companies to authenticated;
grant update (name, is_active, sort_order, archived_at, archive_reason) on public.insurance_companies to authenticated;
grant insert (name, subject, reminder_schedule_id, is_active, sort_order) on public.insurance_types to authenticated;
grant update (name, subject, reminder_schedule_id, is_active, sort_order, archived_at, archive_reason)
  on public.insurance_types to authenticated;

-- renewed_from_id and the status 'renewed' are set by renew_policy (4.8); creating a policy with
-- its receivable goes through create_policy (4.7).
grant insert (number, customer_id, type_id, company_id, vehicle_id, property_id, issued_on, starts_on, expires_on,
              sum_insured, premium, currency, status, referral_source_id, responsible_staff_id, notes)
  on public.policies to authenticated;
grant update (number, type_id, company_id, vehicle_id, property_id, issued_on, starts_on, expires_on, sum_insured,
              status, cancel_reason, referral_source_id, responsible_staff_id, notes, archived_at, archive_reason)
  on public.policies to authenticated;

grant select, insert, update on public.insurance_companies, public.insurance_types, public.policies to service_role;
grant select on public.policies_with_state to service_role;

revoke execute on function public.check_policy() from public, anon, authenticated, service_role;
