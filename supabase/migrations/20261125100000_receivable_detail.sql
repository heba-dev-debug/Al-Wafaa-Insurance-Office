-- One receivable (a debt on the customer) opens on its own page (25/11/2026).
--
-- The office: «الدين ما بينكبس، وما بيفرجيني الملاحظات اللي سجّلتها». A debt had no page: the
-- list, the statement and the receipt showed its number only. Now it has one, with everything the
-- database has on it (what it's for, the notes as they were written, who added it and when, the
-- payments on it), and the customer's «سجل المتابعة» shows debts too, each opening its page.
-- Read only: nothing here changes a row. RLS decides (finance only, followup gets nothing).

create function public.receivable_detail(p_receivable uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'number', r.number,
    'description', r.description,
    'amount', r.amount::text,
    'currency', r.currency,
    'due_on', r.due_on,
    'notes', r.notes,
    'paid', b.paid::text,
    'remaining', b.remaining::text,
    'status', b.status,
    'overdue_days', b.overdue_days,
    'customer', jsonb_build_object('id', c.id, 'number', c.number, 'name', c.full_name),
    'policy', (
      select jsonb_build_object('id', pol.id, 'number', pol.number)
      from public.policies pol where pol.id = r.policy_id
    ),
    'created_at', r.created_at,
    'created_by', public.staff_name(r.created_by),
    'responsible', public.staff_name(r.responsible_staff_id),
    'from_import', r.import_row_id is not null,
    'archived', case when r.archived_at is null then null else jsonb_build_object(
      'at', r.archived_at, 'by', public.staff_name(r.archived_by), 'reason', r.archive_reason) end,
    'paper_ref', (
      select jsonb_build_object('ledger_number', l.number, 'page', pr.page, 'line', pr.line, 'receipt_no', pr.receipt_no)
      from public.paper_refs pr
      join public.ledgers l on l.id = pr.ledger_id
      where pr.receivable_id = r.id and pr.archived_at is null
      order by pr.created_at
      limit 1
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'payment_id', p.id, 'number', p.number, 'paid_at', p.paid_at, 'amount', a.amount::text,
        'reversed', exists (select 1 from public.payment_reversals v where v.payment_id = p.id)
      ) order by p.paid_at, p.number)
      from public.payment_allocations a
      join public.payments p on p.id = a.payment_id
      where a.receivable_id = r.id
    ), '[]'::jsonb)
  )
  from public.receivables r
  join public.receivable_balances b on b.id = r.id
  join public.customers c on c.id = r.customer_id
  where r.id = p_receivable
$$;

-- The customer's timeline: debts too ('receivable', its id in detail, its amount), so a debt
-- added today shows on the file and opens its page. Same 20 lines, newest first.
create or replace function public.customer_timeline(p_customer uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.at desc), '[]')
  from (
    select * from (
      select 'payment' as kind, p.paid_at as at, p.number as ref, p.amount::text as amount, p.currency,
             exists (select 1 from public.payment_reversals v where v.payment_id = p.id) as reversed,
             p.id::text as detail, public.staff_name(p.received_by) as staff
      from public.payments p where p.customer_id = p_customer
      union all
      select 'receivable', r.created_at, r.number, r.amount::text, r.currency::text, false,
             r.id::text, public.staff_name(r.created_by)
      from public.receivables r where r.customer_id = p_customer and r.archived_at is null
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

revoke execute on function public.receivable_detail(uuid) from public, anon;
grant execute on function public.receivable_detail(uuid) to authenticated, service_role;
