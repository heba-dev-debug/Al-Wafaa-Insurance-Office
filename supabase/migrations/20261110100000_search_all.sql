-- 7.1 Quick search at the top of every screen (D-34): one box for a name, a phone, a plate, a
-- policy number, a payment or receipt number, or a ledger and page («دفتر 7 ص 32», «7/32»).
-- The first 5 of each kind. Security invoker: each kind comes back only if RLS lets the person
-- see it (customers, policies, licenses, finance, archive), so nobody finds what they can't open.
--
-- kind: customer | vehicle | policy | vehicle_license | personal_license | payment | ledger
-- target: the record to open (the customer for a vehicle; the ledger for a ledger page), page:
-- the ledger page.

create function public.search_all(p_q text)
returns table (kind text, id uuid, title text, subtitle text, target uuid, page integer)
language sql stable security invoker
set search_path = ''
as $$
  with t as (
    select
      nullif(btrim(p_q), '') as raw,
      replace(replace(replace(public.normalize_ar(p_q), '\', '\\'), '%', '\%'), '_', '\_') as name_q,
      public.normalize_phone(p_q) as phone_q,
      public.normalize_plate(p_q) as digits,
      upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g')) as code_q,
      public.tidy_receipt_no(p_q) as receipt_q,
      -- «دفتر 7 ص 32», «7/32», «د7 ص32»: the ledger number and the page.
      (regexp_match(translate(coalesce(p_q, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '^\s*(?:دفتر|د)?\s*(\d{1,4})\s*(?:/|ص|صفحة|-)\s*(\d{1,5})\s*$')) as ledger_page
  ),
  customers(kind, id, title, subtitle, target, page, rn) as (
    select 'customer'::text as kind, c.id, c.full_name as title,
           concat_ws(' · ', c.number, (select ph.phone from public.customer_phones ph
                                       where ph.customer_id = c.id and ph.archived_at is null
                                       order by ph.is_primary desc, ph.created_at limit 1)) as subtitle,
           c.id as target, null::integer as page,
           row_number() over (order by (c.number = upper(t.raw)) desc, c.full_name) as rn
    from public.customers c, t
    where t.raw is not null and c.archived_at is null
      and (
        (length(t.name_q) >= 2 and c.name_norm like '%' || t.name_q || '%')
        or c.number = upper(t.raw)
        or (t.phone_q is not null and exists (
              select 1 from public.customer_phones ph where ph.customer_id = c.id and ph.phone = t.phone_q and ph.archived_at is null))
      )
  ),
  vehicles(kind, id, title, subtitle, target, page, rn) as (
    select 'vehicle', v.id, v.plate, concat_ws(' · ', nullif(concat_ws(' ', v.make, v.model, v.year::text), ''), c.full_name),
           c.id, null::integer, row_number() over (order by v.plate)
    from public.vehicles v join public.customers c on c.id = v.customer_id, t
    where length(t.digits) >= 4 and v.archived_at is null and v.plate_norm like '%' || t.digits || '%'
  ),
  policies(kind, id, title, subtitle, target, page, rn) as (
    select 'policy', p.id, p.number, concat_ws(' · ', c.full_name, ty.name), p.id, null::integer,
           row_number() over (order by p.expires_on desc)
    from public.policies p
    join public.customers c on c.id = p.customer_id
    join public.insurance_types ty on ty.id = p.type_id, t
    where length(t.code_q) >= 3 and p.archived_at is null and p.number_norm like '%' || t.code_q || '%'
  ),
  licenses(kind, id, title, subtitle, target, page, rn) as (
    select 'vehicle_license', l.id, 'رخصة مركبة ' || v.plate, concat_ws(' · ', c.full_name, '•••• ' || l.number_last4), l.id, null::integer,
           row_number() over (order by l.expires_on desc)
    from public.vehicle_licenses l
    join public.vehicles v on v.id = l.vehicle_id
    join public.customers c on c.id = l.customer_id, t
    where l.archived_at is null and l.status not in ('renewed', 'cancelled')
      and ((length(t.digits) >= 4 and v.plate_norm like '%' || t.digits || '%')
           or (length(t.code_q) between 4 and 30 and l.number_last4 = right(t.code_q, 4)))
    union all
    select 'personal_license', l.id, ty.name, concat_ws(' · ', c.full_name, '•••• ' || l.number_last4), l.id, null::integer,
           row_number() over (order by l.expires_on desc)
    from public.personal_licenses l
    join public.license_types ty on ty.id = l.type_id
    join public.customers c on c.id = l.customer_id, t
    where l.archived_at is null and l.status not in ('renewed', 'cancelled')
      and length(t.code_q) between 4 and 30 and l.number_last4 = right(t.code_q, 4)
  ),
  payments(kind, id, title, subtitle, target, page, rn) as (
    select 'payment', p.id, coalesce('سند ' || r.receipt_no, p.number),
           concat_ws(' · ', p.number, c.full_name, p.currency || ' ' || p.amount::text), p.id, null::integer,
           row_number() over (order by p.paid_at desc)
    from public.payments p
    join public.customers c on c.id = p.customer_id
    left join public.paper_refs r on r.payment_id = p.id and r.archived_at is null, t
    where t.raw is not null
      and (upper(p.number) = upper(t.raw) or upper(replace(p.number, '-', '')) = t.code_q
           or (t.receipt_q is not null and r.receipt_no = t.receipt_q))
  ),
  ledgers(kind, id, title, subtitle, target, page, rn) as (
    select 'ledger', l.id, format('دفتر %s · ص %s', l.number, t.ledger_page[2]),
           nullif(concat_ws(' · ', l.label, case l.kind when 'receipts' then 'سندات' when 'policies' then 'بوالص' else 'غيره' end), ''),
           l.id, t.ledger_page[2]::integer, row_number() over (order by l.kind)
    from public.ledgers l, t
    where t.ledger_page is not null and l.archived_at is null and l.number = t.ledger_page[1]::integer
  )
  select kind, id, title, subtitle, target, page from customers where rn <= 5
  union all select kind, id, title, subtitle, target, page from vehicles where rn <= 5
  union all select kind, id, title, subtitle, target, page from policies where rn <= 5
  union all select kind, id, title, subtitle, target, page from licenses where rn <= 5
  union all select kind, id, title, subtitle, target, page from payments where rn <= 5
  union all select kind, id, title, subtitle, target, page from ledgers where rn <= 5
$$;

revoke execute on function public.search_all(text) from public, anon;
grant execute on function public.search_all(text) to authenticated, service_role;
