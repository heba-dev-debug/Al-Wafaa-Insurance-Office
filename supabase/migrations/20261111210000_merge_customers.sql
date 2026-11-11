-- 4.4 Merging two duplicate customers (D-16): everything the duplicate has moves to the one we
-- keep, and the duplicate is archived with "انضم لـ C-00012" and merged_into_id. Nothing is
-- deleted, and every moved row lands in audit_log with the reason.
--
-- Money (#47, option 3): receivables and payments move too, so the statement, the balances,
-- the receipts and the payment screen all keep working as they are. Only customer_id changes,
-- only inside this function (app.merging, local to its transaction); amounts, currencies,
-- numbers and allocations never change (D-15), and the audit log shows each moved row.
-- The manager (owner) merges, since money moves.

-- Receivables: the customer can change during a merge only.
create or replace function public.guard_receivable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.amount <> old.amount or new.currency <> old.currency or new.number <> old.number
     or (new.customer_id <> old.customer_id and coalesce(current_setting('app.merging', true), '') <> 'on') then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('receivable %s: amount, currency, customer and number never change', old.number);
  end if;
  if old.archived_at is null and new.archived_at is not null and exists (
    select 1 from public.payment_allocations a
    where a.receivable_id = old.id
      and not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id)
  ) then
    raise exception 'invalid_input'
      using errcode = 'P0001', detail = format('receivable %s has payments: reverse them first', old.number);
  end if;
  return new;
end;
$$;

-- Payments never change, except their customer during a merge. The trigger keeps its name so it
-- still runs before stamp_row (alphabetical), and compares the rows before the stamp.
create function public.guard_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.merging', true), '') = 'on'
     and (to_jsonb(new) - 'customer_id') = (to_jsonb(old) - 'customer_id') then
    return new;
  end if;
  raise exception '% on % is not allowed: these rows never change', lower(tg_op), tg_table_name
    using errcode = 'restrict_violation';
end;
$$;

drop trigger never_changes on public.payments;
create trigger never_changes before update on public.payments
  for each row execute function public.guard_payment();

create index customers_merged_into_idx on public.customers (merged_into_id) where merged_into_id is not null;

-- What the merge screen shows before the second click: both customers and, per table, how many
-- rows will move.
create function public.merge_preview(p_keep uuid, p_merge uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  k public.customers;
  m public.customers;
  fk record;
  n bigint;
  counts jsonb := '{}';
begin
  if public.current_staff_id() is null or public.staff_role() <> 'owner' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'الدمج للمدير بس.');
  end if;
  select * into k from public.customers where id = p_keep;
  select * into m from public.customers where id = p_merge;
  if k.id is null or m.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'العميل مش موجود.');
  end if;
  for fk in select * from public.customer_references() loop
    execute format('select count(*) from %s where %I = $1', fk.tbl, fk.col) into n using p_merge;
    if n > 0 then counts := counts || jsonb_build_object(fk.tbl::text, n); end if;
  end loop;
  return jsonb_build_object('ok', true,
    'keep', jsonb_build_object('id', k.id, 'number', k.number, 'full_name', k.full_name, 'archived', k.archived_at is not null),
    'merge', jsonb_build_object('id', m.id, 'number', m.number, 'full_name', m.full_name, 'archived', m.archived_at is not null),
    'moves', counts);
end;
$$;

-- Every column that points at a customer (found from the foreign keys, so a table added later
-- moves too), except customers' own merged_into_id.
create function public.customer_references()
returns table (tbl regclass, col name)
language sql stable
set search_path = ''
as $$
  select c.conrelid::regclass, a.attname
  from pg_catalog.pg_constraint c
  join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f' and c.confrelid = 'public.customers'::regclass and cardinality(c.conkey) = 1
    and c.conrelid <> 'public.customers'::regclass
  -- Assets, then documents, then the rest: reminders and follow-ups check that their document
  -- belongs to the same customer (check_subject), so the documents move first.
  order by case c.conrelid::regclass::text
      when 'public.vehicles' then 0 when 'public.properties' then 0
      when 'public.policies' then 1 when 'public.vehicle_licenses' then 1 when 'public.personal_licenses' then 1
      else 2 end,
    c.conrelid::regclass::text, a.attname
$$;

create function public.merge_customers(p_keep uuid, p_merge uuid, p_reason text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  k public.customers;
  m public.customers;
  v_staff uuid := public.current_staff_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  fk record;
  n bigint;
  counts jsonb := '{}';
begin
  if v_staff is null or public.staff_role() <> 'owner' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'الدمج للمدير بس.');
  end if;
  if v_reason = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'reason', 'message', 'السبب لازم ينكتب.');
  end if;
  if p_keep = p_merge then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'اختاري عميلين مختلفين.');
  end if;

  -- Both rows locked, in a fixed order, so two merges at once can't cross.
  perform 1 from public.customers where id in (p_keep, p_merge) order by id for update;
  select * into k from public.customers where id = p_keep;
  select * into m from public.customers where id = p_merge;
  if k.id is null or m.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'العميل مش موجود.');
  end if;
  if k.archived_at is not null or m.archived_at is not null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'واحد من العميلين مؤرشف أو مدموج من قبل.');
  end if;

  v_reason := format('دمج %s بـ %s: %s', m.number, k.number, v_reason);
  perform set_config('app.reason', v_reason, true);
  perform set_config('app.merging', 'on', true);

  -- What can't be twice on one customer: the same phone, a second main phone, a second ID,
  -- a second open portal link. The duplicate's copy is archived (or stopped) first.
  update public.customer_phones mp set archived_at = now(), archive_reason = v_reason
  where mp.customer_id = m.id and mp.archived_at is null
    and exists (select 1 from public.customer_phones kp
                where kp.customer_id = k.id and kp.archived_at is null and kp.phone = mp.phone);
  update public.customer_phones set is_primary = false
  where customer_id = m.id and is_primary and archived_at is null
    and exists (select 1 from public.customer_phones kp where kp.customer_id = k.id and kp.is_primary and kp.archived_at is null);
  update public.customer_identities set archived_at = now(), archive_reason = v_reason
  where customer_id = m.id and archived_at is null
    and exists (select 1 from public.customer_identities ki where ki.customer_id = k.id and ki.archived_at is null);
  update public.portal_links set revoked_at = now(), revoked_by = v_staff, revoke_reason = 'revoked'
  where customer_id = m.id and revoked_at is null;

  for fk in select * from public.customer_references() loop
    execute format('update %s set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col) using k.id, m.id;
    get diagnostics n = row_count;
    if n > 0 then counts := counts || jsonb_build_object(fk.tbl::text, n); end if;
  end loop;

  -- Anyone merged into the duplicate before now points at the one we keep (one level only).
  update public.customers set merged_into_id = k.id where merged_into_id = m.id;

  update public.customers
  set archived_at = now(), archive_reason = format('انضم لـ %s: %s', k.number, btrim(p_reason)), merged_into_id = k.id
  where id = m.id;

  -- The one we keep says yes to WhatsApp if either did (the consent date stays the earliest).
  if m.whatsapp_consent and not k.whatsapp_consent then
    update public.customers set whatsapp_consent = true where id = k.id;
  end if;

  perform set_config('app.merging', 'off', true);
  return jsonb_build_object('ok', true, 'keep', k.id, 'number', k.number, 'moved', counts);
end;
$$;

revoke execute on function public.guard_payment(), public.customer_references() from public, anon, authenticated;
revoke execute on function public.merge_preview(uuid, uuid), public.merge_customers(uuid, uuid, text) from public, anon;
grant execute on function public.merge_preview(uuid, uuid), public.merge_customers(uuid, uuid, text) to authenticated, service_role;
