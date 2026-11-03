-- The parts of Supabase our migrations lean on, so `npm run test:db` runs them on PGlite
-- (real Postgres inside Node, no Docker). Tests only: never applied to a real project.
-- Grants copy Supabase's most open defaults ("Automatically expose new tables" on),
-- so the tests prove our migrations lock things down themselves.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create schema extensions;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  created_at timestamptz not null default now()
);

-- Same as Supabase: the request's JWT claims, set per request by PostgREST.
create function auth.jwt() returns jsonb
language sql stable
as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

create function auth.uid() returns uuid
language sql stable
as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;

grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;

-- Supabase Vault, just enough for the migrations: create_secret and decrypted_secrets (D-28).
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text not null);
create view vault.decrypted_secrets as select id, name, description, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '')
returns uuid
language sql
as $$ insert into vault.secrets (name, description, secret) values (new_name, new_description, new_secret) returning id $$;
revoke all on schema vault from public;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
