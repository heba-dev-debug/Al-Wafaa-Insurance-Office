-- RLS that checks the permission once per query instead of once per row.
-- `using (public.has_permission('customers'))` ran the function for every row: on 50,000 customers
-- (plus their phones and vehicles inside customer_list) a signed-in list passed Supabase's
-- statement timeout. Wrapped in `(select …)`, Postgres runs it once and reuses the answer
-- (an "initplan"). Who may see or change what is exactly the same as before.

drop policy referral_sources_select on public.referral_sources;
drop policy referral_sources_insert on public.referral_sources;
drop policy referral_sources_update on public.referral_sources;
create policy referral_sources_select on public.referral_sources for select to authenticated
  using ((select public.current_staff_id()) is not null);
create policy referral_sources_insert on public.referral_sources for insert to authenticated
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
create policy referral_sources_update on public.referral_sources for update to authenticated
  using ((select public.has_permission('settings'))) with check ((select public.has_permission('settings')));

drop policy customers_select on public.customers;
drop policy customers_insert on public.customers;
drop policy customers_update on public.customers;
create policy customers_select on public.customers for select to authenticated
  using ((select public.has_permission('customers')));
create policy customers_insert on public.customers for insert to authenticated
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
create policy customers_update on public.customers for update to authenticated
  using ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');

drop policy customer_phones_select on public.customer_phones;
drop policy customer_phones_insert on public.customer_phones;
drop policy customer_phones_update on public.customer_phones;
create policy customer_phones_select on public.customer_phones for select to authenticated
  using ((select public.has_permission('customers')));
create policy customer_phones_insert on public.customer_phones for insert to authenticated
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
create policy customer_phones_update on public.customer_phones for update to authenticated
  using ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');

drop policy customer_identities_select on public.customer_identities;
drop policy customer_identities_archive on public.customer_identities;
create policy customer_identities_select on public.customer_identities for select to authenticated
  using ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
create policy customer_identities_archive on public.customer_identities for update to authenticated
  using ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');

drop policy vehicles_select on public.vehicles;
drop policy vehicles_insert on public.vehicles;
drop policy vehicles_update on public.vehicles;
create policy vehicles_select on public.vehicles for select to authenticated
  using ((select public.has_permission('customers')));
create policy vehicles_insert on public.vehicles for insert to authenticated
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
create policy vehicles_update on public.vehicles for update to authenticated
  using ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');

drop policy properties_select on public.properties;
drop policy properties_insert on public.properties;
drop policy properties_update on public.properties;
create policy properties_select on public.properties for select to authenticated
  using ((select public.has_permission('customers')));
create policy properties_insert on public.properties for insert to authenticated
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
create policy properties_update on public.properties for update to authenticated
  using ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup')
  with check ((select public.has_permission('customers')) and (select public.staff_role()) <> 'followup');
