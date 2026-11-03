-- 1.3 Customers: referral sources, customers, their phones, and their identity numbers.
-- Decisions: D-13 (phones with the country code), D-16 (archive, merged_into_id), D-28 (identity
-- numbers encrypted, masked, every reveal logged), D-34 (Arabic search).
--
-- Who may do what (docs/DATABASE.md, RLS summary):
--   customers, phones, referral sources: followup reads; office and owner read and write.
--   customer_identities: followup sees nothing; office sees the last 4 digits; the full number
--   only through reveal_identity() with the sensitive permission, and every reveal is logged.

-- ---------------------------------------------------------------------------
-- The identity key (D-28)
-- ---------------------------------------------------------------------------

-- Made on the server, once, with random bytes: it never appears in the repository or a chat.
-- ⚠️ Copy it to the shared vault after the first deploy (docs/BACKUP.md): a restore into
-- another project can't read the numbers without it.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'identity_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'identity_key',
      'Encrypts customer identity numbers (D-28). Keep a copy in the shared vault.'
    );
  end if;
end;
$$;

create function public.identity_key()
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  k text;
begin
  select s.decrypted_secret into k from vault.decrypted_secrets s where s.name = 'identity_key';
  if k is null then
    raise exception 'identity_key is missing from Supabase Vault (D-28)';
  end if;
  return k;
end;
$$;

-- An identity number in one form, so «0-12345678-9» and «012345678 9» are the same number.
create function public.normalize_identity(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select nullif(upper(regexp_replace(
    translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
    '[^0-9A-Za-z]', '', 'g'
  )), '')
$$;

-- Keyed hash for searching by number without storing it readable.
create function public.identity_hash(p_number text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select encode(extensions.hmac(public.normalize_identity(p_number), public.identity_key(), 'sha256'), 'hex')
$$;

-- ---------------------------------------------------------------------------
-- Referral sources ("مين أحاله؟"), a short list kept in settings (4.10)
-- ---------------------------------------------------------------------------

create table public.referral_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  name_norm text generated always as (public.normalize_ar(name)) stored,
  kind text not null default 'other' check (kind in ('person', 'ad', 'customer', 'other')),
  -- When a customer referred them; the column is added below, once customers exists.
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

create unique index referral_sources_name_key on public.referral_sources (name_norm) where archived_at is null;

select public.setup_data_table('public.referral_sources');

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------

create sequence public.customer_number_seq;

-- C-00001 … C-99999, then C-100000: never cut short.
create function public.next_customer_number()
returns text
language sql volatile security definer
set search_path = ''
as $$
  select 'C-' || lpad(n::text, greatest(5, length(n::text)), '0')
  from (select nextval('public.customer_number_seq') as n) s
$$;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  number text not null default public.next_customer_number(),
  full_name text not null check (length(btrim(full_name)) between 2 and 150),
  name_norm text generated always as (public.normalize_ar(full_name)) stored,
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  area text check (area is null or length(area) <= 100),
  address text check (address is null or length(address) <= 300),
  referral_source_id uuid references public.referral_sources (id),
  notes text check (notes is null or length(notes) <= 2000),
  -- Reminders only go to customers who agreed (D-22). consent_at is set by the database.
  whatsapp_consent boolean not null default false,
  consent_at timestamptz,
  -- Set when this record was merged into another one (4.4); the merged record is archived.
  merged_into_id uuid references public.customers (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint customers_not_merged_into_self check (merged_into_id is null or merged_into_id <> id),
  constraint customers_merged_is_archived check (merged_into_id is null or archived_at is not null)
);

create unique index customers_number_key on public.customers (number);
create index customers_name_trgm on public.customers using gin (name_norm extensions.gin_trgm_ops);
create index customers_active_idx on public.customers (created_at desc) where archived_at is null;
create index customers_referral_idx on public.customers (referral_source_id);

-- When consent is given, remember when; when it's taken back, clear it (the audit log keeps the history).
create function public.stamp_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.whatsapp_consent and (tg_op = 'INSERT' or not old.whatsapp_consent) then
    new.consent_at := now();
  elsif not new.whatsapp_consent then
    new.consent_at := null;
  else
    new.consent_at := old.consent_at;
  end if;
  return new;
end;
$$;

alter table public.referral_sources add column customer_id uuid references public.customers (id),
  add constraint referral_sources_customer_kind check (customer_id is null or kind = 'customer');

create trigger stamp_consent before insert or update on public.customers
  for each row execute function public.stamp_consent();

select public.setup_data_table('public.customers');

-- ---------------------------------------------------------------------------
-- Phones
-- ---------------------------------------------------------------------------

create table public.customer_phones (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  phone text not null check (public.is_e164(phone)),
  label text check (label is null or length(label) <= 40),
  is_primary boolean not null default false,
  -- null until someone checks: true, on WhatsApp; false, not.
  on_whatsapp boolean,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

-- One main number per customer, and the same number not twice on one customer.
create unique index customer_phones_one_primary on public.customer_phones (customer_id) where is_primary and archived_at is null;
create unique index customer_phones_no_repeat on public.customer_phones (customer_id, phone) where archived_at is null;
create index customer_phones_phone_idx on public.customer_phones (phone);

select public.setup_data_table('public.customer_phones');

-- ---------------------------------------------------------------------------
-- Identity numbers (D-28)
-- ---------------------------------------------------------------------------

create table public.customer_identities (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  id_type text not null check (id_type in ('national_id', 'passport', 'company', 'other')),
  number_enc bytea not null,
  number_hash text not null,
  last4 text not null check (last4 ~ '^[0-9A-Z]{1,4}$'),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

create unique index customer_identities_one_per_customer on public.customer_identities (customer_id) where archived_at is null;
create index customer_identities_hash_idx on public.customer_identities (number_hash);

-- The audit log never stores the number, only that it changed.
select public.setup_data_table('public.customer_identities', array['number_enc', 'number_hash']);

-- Save or replace a customer's identity number. The only way numbers are written.
create function public.set_identity(p_customer uuid, p_type text, p_number text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  n text := public.normalize_identity(p_number);
  rid uuid;
begin
  if not public.has_permission('customers') or public.staff_role() = 'followup' then
    raise exception 'not allowed to change identity numbers' using errcode = 'insufficient_privilege';
  end if;
  if n is null or length(n) < 4 or length(n) > 30 then
    raise exception 'invalid identity number' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.customers c where c.id = p_customer and c.archived_at is null) then
    raise exception 'customer not found' using errcode = 'no_data_found';
  end if;

  update public.customer_identities
     set id_type = p_type,
         number_enc = extensions.pgp_sym_encrypt(n, public.identity_key()),
         number_hash = public.identity_hash(n),
         last4 = right(n, 4)
   where customer_id = p_customer and archived_at is null
  returning id into rid;

  if rid is null then
    insert into public.customer_identities (customer_id, id_type, number_enc, number_hash, last4)
    values (p_customer, p_type, extensions.pgp_sym_encrypt(n, public.identity_key()), public.identity_hash(n), right(n, 4))
    returning id into rid;
  end if;
  return rid;
end;
$$;

-- The full number, for staff with the sensitive permission. Every call is logged (D-17, D-28),
-- refused ones too, so this returns a result instead of raising (an error would undo the log).
--   {"ok": true, "number": "…"} · {"ok": false, "code": "forbidden"} · {"ok": false, "code": "not_found"}
create function public.reveal_identity(p_customer uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r record;
begin
  if public.current_staff_id() is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not public.has_permission('sensitive') then
    perform public.audit_event('reveal', 'customer_identities', null, 'refused: no sensitive permission',
      jsonb_build_object('customer_id', p_customer));
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select i.id, i.number_enc into r
  from public.customer_identities i
  where i.customer_id = p_customer and i.archived_at is null;
  if r.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform public.audit_event('reveal', 'customer_identities', r.id, null, jsonb_build_object('customer_id', p_customer));
  return jsonb_build_object('ok', true, 'number', extensions.pgp_sym_decrypt(r.number_enc, public.identity_key()));
end;
$$;

-- Customers with this identity number, found by hash (for "في عميل مشابه" and the import).
create function public.find_customers_by_identity(p_number text)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select i.customer_id
  from public.customer_identities i
  where public.has_permission('customers')
    and public.staff_role() <> 'followup'
    and i.archived_at is null
    and i.number_hash = public.identity_hash(p_number)
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

-- Read: anyone with customers (followup included). Write: customers, but not followup.
create policy referral_sources_select on public.referral_sources for select to authenticated
  using (public.current_staff_id() is not null);
create policy referral_sources_insert on public.referral_sources for insert to authenticated
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');
create policy referral_sources_update on public.referral_sources for update to authenticated
  using (public.has_permission('settings')) with check (public.has_permission('settings'));

create policy customers_select on public.customers for select to authenticated
  using (public.has_permission('customers'));
create policy customers_insert on public.customers for insert to authenticated
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');
create policy customers_update on public.customers for update to authenticated
  using (public.has_permission('customers') and public.staff_role() <> 'followup')
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');

create policy customer_phones_select on public.customer_phones for select to authenticated
  using (public.has_permission('customers'));
create policy customer_phones_insert on public.customer_phones for insert to authenticated
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');
create policy customer_phones_update on public.customer_phones for update to authenticated
  using (public.has_permission('customers') and public.staff_role() <> 'followup')
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');

-- Identities: no followup at all; writes only through set_identity().
create policy customer_identities_select on public.customer_identities for select to authenticated
  using (public.has_permission('customers') and public.staff_role() <> 'followup');
create policy customer_identities_archive on public.customer_identities for update to authenticated
  using (public.has_permission('customers') and public.staff_role() <> 'followup')
  with check (public.has_permission('customers') and public.staff_role() <> 'followup');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.referral_sources, public.customers, public.customer_phones, public.customer_identities
  from anon, authenticated;
revoke all on sequence public.customer_number_seq from anon, authenticated;

grant select on public.referral_sources, public.customers, public.customer_phones to authenticated;
grant insert (name, kind, customer_id, sort_order) on public.referral_sources to authenticated;
grant update (name, kind, customer_id, sort_order, archived_at, archive_reason) on public.referral_sources to authenticated;

-- number, name_norm, consent_at and merged_into_id are set by the database or by merge (4.4).
grant insert (full_name, email, area, address, referral_source_id, notes, whatsapp_consent) on public.customers to authenticated;
grant update (full_name, email, area, address, referral_source_id, notes, whatsapp_consent, archived_at, archive_reason)
  on public.customers to authenticated;

grant insert (customer_id, phone, label, is_primary, on_whatsapp) on public.customer_phones to authenticated;
grant update (phone, label, is_primary, on_whatsapp, archived_at, archive_reason) on public.customer_phones to authenticated;

-- Never the encrypted number or its hash: only the masked part.
grant select (id, customer_id, id_type, last4, created_at, created_by, updated_at, updated_by,
              archived_at, archived_by, archive_reason)
  on public.customer_identities to authenticated;
grant update (archived_at, archive_reason) on public.customer_identities to authenticated;

grant select, insert, update on public.referral_sources, public.customers, public.customer_phones,
  public.customer_identities to service_role;
grant usage on sequence public.customer_number_seq to service_role;

revoke execute on function
  public.identity_key(),
  public.normalize_identity(text),
  public.identity_hash(text),
  public.next_customer_number(),
  public.stamp_consent(),
  public.set_identity(uuid, text, text),
  public.reveal_identity(uuid),
  public.find_customers_by_identity(text)
from public, anon, authenticated, service_role;

grant execute on function public.normalize_identity(text) to authenticated, service_role;
grant execute on function public.next_customer_number() to authenticated, service_role;
grant execute on function
  public.set_identity(uuid, text, text),
  public.reveal_identity(uuid),
  public.find_customers_by_identity(text)
to authenticated, service_role;
