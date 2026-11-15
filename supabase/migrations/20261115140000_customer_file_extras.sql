-- The customer file (4.3) on its plan: their documents (a card each, expired first) and the
-- timeline (the last 20 things that happened). Security invoker: RLS decides, so payments show
-- only to staff with finance, contacts and messages only with followup, and so on.
--
-- customer_documents(customer): policies and licenses in force, waiting for renewal, or drafts;
--   an expired one within the last year. Days from the server (D-36).
-- customer_timeline(customer): payments (and whether reversed), contacts, WhatsApp messages and
--   calls, and new or renewed policies, newest first. Amounts as text (D-15).

create function public.customer_documents(p_customer uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', d.subject_type, 'id', d.subject_id, 'title', d.kind_label, 'detail', d.detail,
           'status', d.status, 'expires_on', d.expires_on, 'days_left', d.expires_on - public.today_hebron())
         order by (d.expires_on < public.today_hebron()) desc, d.expires_on), '[]')
  from public.expiring_documents d
  where d.customer_id = p_customer
    and d.status in ('draft', 'active', 'awaiting_renewal')
    and d.expires_on >= public.today_hebron() - 365
$$;

create function public.customer_timeline(p_customer uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.at desc), '[]')
  from (
    select * from (
      select 'payment' as kind, p.paid_at as at, p.number as ref, p.amount::text as amount, p.currency,
             exists (select 1 from public.payment_reversals v where v.payment_id = p.id) as reversed,
             null::text as detail, public.staff_name(p.received_by) as staff
      from public.payments p where p.customer_id = p_customer
      union all
      select 'contact', c.at, null, null, null, false, c.outcome, public.staff_name(c.staff_id)
      from public.contact_logs c where c.customer_id = p_customer
      union all
      select 'whatsapp_' || m.kind, m.at, null, null, null, false, m.status, public.staff_name(m.staff_id)
      from public.message_attempts m where m.customer_id = p_customer
      union all
      select case when pol.renewed_from_id is null then 'policy_new' else 'policy_renewed' end, pol.created_at,
             pol.number, null, null, false, ty.name, public.staff_name(pol.created_by)
      from public.policies pol join public.insurance_types ty on ty.id = pol.type_id
      where pol.customer_id = p_customer and pol.archived_at is null
    ) u
    order by u.at desc
    limit 20
  ) t
$$;

revoke execute on function public.customer_documents(uuid), public.customer_timeline(uuid) from public, anon;
grant execute on function public.customer_documents(uuid), public.customer_timeline(uuid) to authenticated, service_role;
