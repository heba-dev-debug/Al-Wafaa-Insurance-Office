-- 9.2 What the customer portal shows (D-27, R-17): portal_open(token) now returns, besides the
-- first name and the office, the customer's own documents, what they still owe, and their payments.
-- Still only through the secret key, still one counted open per call.
--
-- Documents: policies and licenses that are in force or waiting for renewal (not drafts, renewed
-- or cancelled ones), and an expired one only within the last year. Expired first, then the
-- soonest. Amounts as text (D-15). Payments: the last 20, without reversed ones.
-- Never: identity or license numbers, notes, staff, or anything of another customer (D-27).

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
               'expires_on', d.expires_on, 'days_left', d.expires_on - v_today)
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

revoke execute on function public.portal_open(text) from public, anon, authenticated;
grant execute on function public.portal_open(text) to service_role;
