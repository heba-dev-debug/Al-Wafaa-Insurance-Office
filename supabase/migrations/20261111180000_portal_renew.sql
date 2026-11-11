-- 9.3 «بدي أجدد» on the portal (D-27, R-17): the customer asks to renew a document from their own
-- link, and it lands on today's list for whoever is responsible, like the confirmation link (6.6).
--
-- portal_renew(token, kind, id): through the secret key only. The document must be this customer's,
-- shown on the portal, and expired or ending within 30 days. Any pending reminder stops (the
-- customer answered, D-21); the open follow-up is marked "asked to renew" with top priority, or a
-- new one is made for today. A second press changes nothing and says it already arrived.
-- portal_open() now tells each document whether a renewal was asked, so the page remembers.

create or replace function public.portal_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  o record;
  v_name text;
  v_today date := public.today_hebron();
begin
  select o2.name, coalesce(o2.whatsapp, o2.phones[1]) as whatsapp into o from public.office_settings o2 limit 1;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,60}$' then
    return jsonb_build_object('state', 'not_found', 'office', o.name, 'office_whatsapp', o.whatsapp);
  end if;
  select pl.* into l from public.portal_links pl
  join public.customers c on c.id = pl.customer_id
  where pl.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and pl.revoked_at is null and c.archived_at is null
  for update of pl;
  if l.id is null then
    return jsonb_build_object('state', 'not_found', 'office', o.name, 'office_whatsapp', o.whatsapp);
  end if;

  update public.portal_links set open_count = open_count + 1, last_opened_at = now() where id = l.id;
  select split_part(btrim(c.full_name), ' ', 1) into v_name from public.customers c where c.id = l.customer_id;

  return jsonb_build_object(
    'state', 'ok',
    'customer_id', l.customer_id,
    'first_name', v_name,
    'office', o.name,
    'office_whatsapp', o.whatsapp,
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kind', d.subject_type, 'id', d.subject_id, 'title', d.kind_label, 'detail', d.detail,
               'expires_on', d.expires_on, 'days_left', d.expires_on - v_today,
               'renew_requested', exists (select 1 from public.follow_up_tasks f
                                          where f.subject_type = d.subject_type and f.subject_id = d.subject_id
                                            and f.status <> 'closed' and f.renewal_requested_at is not null))
             order by (d.expires_on < v_today) desc, d.expires_on)
      from public.expiring_documents d
      where d.customer_id = l.customer_id
        and d.status in ('active', 'awaiting_renewal')
        and d.expires_on >= v_today - 365), '[]'),
    'remaining', coalesce((
      select jsonb_agg(jsonb_build_object('currency', b.currency, 'amount', b.remaining::text) order by b.currency)
      from public.customer_balances b
      where b.customer_id = l.customer_id and b.remaining > 0), '[]'),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('paid_at', x.paid_at, 'amount', x.amount::text, 'currency', x.currency, 'method', x.method)
             order by x.paid_at desc)
      from (
        select p.paid_at, p.amount, p.currency, p.method from public.payments p
        where p.customer_id = l.customer_id
          and not exists (select 1 from public.payment_reversals v where v.payment_id = p.id)
        order by p.paid_at desc limit 20
      ) x), '[]')
  );
end;
$$;

create function public.portal_renew(p_token text, p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  d record;
  v_task uuid;
  v_already timestamptz;
  v_today date := public.today_hebron();
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,60}$' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select pl.* into l from public.portal_links pl
  join public.customers c on c.id = pl.customer_id
  where pl.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and pl.revoked_at is null and c.archived_at is null;
  if l.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select x.* into d from public.expiring_documents x
  where x.subject_type = p_kind and x.subject_id = p_id and x.customer_id = l.customer_id
    and x.status in ('active', 'awaiting_renewal') and x.expires_on >= v_today - 365;
  if d.subject_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if d.expires_on > v_today + 30 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select f.id, f.renewal_requested_at into v_task, v_already from public.follow_up_tasks f
  where f.subject_type = p_kind and f.subject_id = p_id and f.status <> 'closed'
  for update;
  if v_already is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  update public.reminders
     set status = 'confirmed', stopped_reason = 'العميل طلب التجديد من البوابة'
   where subject_type = p_kind and subject_id = p_id and status in ('scheduled', 'ready');

  if v_task is null then
    insert into public.follow_up_tasks (subject_type, subject_id, customer_id, assigned_to, due_on)
    values (p_kind, p_id, l.customer_id, d.responsible_staff_id, v_today)
    returning id into v_task;
  end if;
  update public.follow_up_tasks
     set customer_replied_at = coalesce(customer_replied_at, now()),
         renewal_requested_at = now(),
         status = case when status = 'snoozed' then 'open' else status end,
         due_on = least(due_on, v_today),
         priority = public.followup_priority(d.expires_on - v_today, unanswered_count, true)
   where id = v_task;

  return jsonb_build_object('ok', true, 'already', false);
end;
$$;

revoke execute on function public.portal_open(text), public.portal_renew(text, text, uuid) from public, anon, authenticated;
grant execute on function public.portal_open(text), public.portal_renew(text, text, uuid) to service_role;
