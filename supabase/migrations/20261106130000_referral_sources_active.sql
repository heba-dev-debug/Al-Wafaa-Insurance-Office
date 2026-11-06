-- 4.10 The lists in settings are stopped, never deleted: a stopped one stays on old records but
-- isn't offered for new ones. Insurance types, companies and license types already have
-- is_active; referral sources get it too, so all four lists work the same way.

alter table public.referral_sources add column is_active boolean not null default true;

grant insert (is_active) on public.referral_sources to authenticated;
grant update (is_active) on public.referral_sources to authenticated;
