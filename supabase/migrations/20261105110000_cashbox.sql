-- 5.5 The day's cashbox and closing it (D-39). Read with docs/DATABASE.md, "المالية".
--
-- * What a staff member received on a day (Palestine's day, D-12) is computed from payments:
--   received_by them, paid that day, and not reversed. By method, then currency.
-- * "إغلاق اليوم": they type what's in their hand for each method and currency, and
--   close_cashbox() works out the difference here, saves expected, counted and difference
--   together, once per staff member and day, and never changes it (cash_closings, 1.7).
-- * Each staff member sees their own day; the manager (owner) sees everyone's.
-- * A payment recorded or reversed after the day was closed doesn't change the closing. The
--   cashbox shows it instead: "changed_since" is true when the live total no longer matches.
-- Amounts as text (D-15).

-- {"cash": {"ILS": "1250.00"}, "cheque": {"ILS": "300.00"}} for one staff member and day.
create function public.cashbox_expected(p_staff uuid, p_date date)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(m.method, m.by_currency), '{}'::jsonb)
  from (
    select c.method, jsonb_object_agg(c.currency, c.total::text) as by_currency
    from (
      select p.method, p.currency::text as currency, sum(p.amount)::numeric(14, 2) as total
      from public.payments p
      where p.received_by = p_staff
        and p.paid_at >= (p_date::timestamp at time zone 'Asia/Hebron')
        and p.paid_at < ((p_date + 1)::timestamp at time zone 'Asia/Hebron')
        and not exists (select 1 from public.payment_reversals v where v.payment_id = p.id)
      group by p.method, p.currency
    ) c
    group by c.method
  ) m
$$;

-- The cashbox screen. p_date defaults to today. p_staff: one staff member (the manager only,
-- for someone else); null = yourself, or everyone who received or closed that day, for the manager.
-- Returns {"date", "is_owner", "staff": [{"staff_id", "name", "lines": [{"method", "currency",
--   "amount", "count"}], "reversed", "closing": null | {"id", "expected", "counted", "difference",
--   "note", "at", "changed_since"}}]}
create function public.cashbox(p_date date default null, p_staff uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  is_owner boolean := public.staff_role() = 'owner';
  d date := coalesce(p_date, public.today_hebron());
  day_start timestamptz := d::timestamp at time zone 'Asia/Hebron';
  day_end timestamptz := (d + 1)::timestamp at time zone 'Asia/Hebron';
  who uuid[];
begin
  if me is null or not public.has_permission('finance') then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the finance permission';
  end if;
  if p_staff is not null and p_staff <> me and not is_owner then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'only the manager sees another staff member''s cashbox';
  end if;
  if d > public.today_hebron() then
    raise exception 'future_date' using errcode = 'P0001', detail = 'the cashbox of a day that hasn''t come';
  end if;

  if p_staff is not null then
    who := array[p_staff];
  elsif is_owner then
    select array_agg(distinct s) into who from (
      select me as s
      union select p.received_by from public.payments p where p.paid_at >= day_start and p.paid_at < day_end
      union select c.staff_id from public.cash_closings c where c.date = d
    ) x;
  else
    who := array[me];
  end if;

  return jsonb_build_object(
    'date', d,
    'is_owner', is_owner,
    'staff', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by (t.staff_id <> me), t.name)
      from (
        select s.id as staff_id, s.name,
          coalesce((
            select jsonb_agg(jsonb_build_object('method', l.method, 'currency', l.currency,
                     'amount', l.total::text, 'count', l.n)
                   order by array_position(array['cash', 'cheque', 'transfer', 'card'], l.method), l.currency)
            from (
              select p.method, p.currency::text as currency, sum(p.amount)::numeric(14, 2) as total, count(*) as n
              from public.payments p
              where p.received_by = s.id and p.paid_at >= day_start and p.paid_at < day_end
                and not exists (select 1 from public.payment_reversals v where v.payment_id = p.id)
              group by p.method, p.currency
            ) l
          ), '[]'::jsonb) as lines,
          (select count(*) from public.payments p
             where p.received_by = s.id and p.paid_at >= day_start and p.paid_at < day_end
               and exists (select 1 from public.payment_reversals v where v.payment_id = p.id)) as reversed,
          (select jsonb_build_object('id', c.id, 'expected', c.expected, 'counted', c.counted,
                    'difference', c.difference, 'note', c.note, 'at', c.created_at,
                    'changed_since', c.expected <> public.cashbox_expected(s.id, d))
             from public.cash_closings c where c.staff_id = s.id and c.date = d) as closing
        from public.staff s
        where s.id = any(who)
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

-- "إغلاق اليوم" for yourself. p_counted is what's in your hand, in the same shape as expected:
-- {"cash": {"ILS": "1200.00"}}. Every method and currency you received needs a count (0 is a
-- count); one you didn't receive may be counted too, and shows as a difference.
-- Returns the closing: {"id", "date", "expected", "counted", "difference", "note", "at"}.
create function public.close_cashbox(p_date date, p_counted jsonb, p_note text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := public.current_staff_id();
  v_expected jsonb;
  v_counted jsonb := '{}';
  v_difference jsonb := '{}';
  m text;
  cur text;
  by_currency jsonb;
  raw text;
  amt numeric;
  e_amt numeric(14, 2);
  c_amt numeric(14, 2);
  rid uuid;
  closed_at timestamptz;
begin
  if me is null or not public.has_permission('finance') then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the finance permission';
  end if;
  if p_date is null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'which day to close';
  end if;
  if p_date > public.today_hebron() then
    raise exception 'future_date' using errcode = 'P0001', detail = 'a day that hasn''t come can''t be closed';
  end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the note is at most 1000 characters';
  end if;
  if p_counted is null or jsonb_typeof(p_counted) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'counted is {"method": {"currency": "amount"}}';
  end if;

  -- The counts: known methods and currencies, amounts of zero or more with at most two decimals.
  for m, by_currency in select * from jsonb_each(p_counted) loop
    if m not in ('cash', 'transfer', 'cheque', 'card') or jsonb_typeof(by_currency) <> 'object' then
      raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown method %s', m);
    end if;
    for cur, raw in select key, value #>> '{}' from jsonb_each(by_currency) loop
      if cur not in ('ILS', 'JOD', 'USD') then
        raise exception 'invalid_input' using errcode = 'P0001', detail = format('unknown currency %s', cur);
      end if;
      begin
        amt := raw::numeric;
      exception when others then
        amt := null;
      end;
      if amt is null or amt < 0 or amt <> round(amt, 2) or amt >= 1e12 then
        raise exception 'invalid_input' using errcode = 'P0001', detail = format('%s %s: the count must be zero or more, two decimals at most', m, cur);
      end if;
      v_counted := jsonb_set(v_counted, array[m], coalesce(v_counted -> m, '{}') || jsonb_build_object(cur, amt::numeric(14, 2)::text));
    end loop;
  end loop;

  -- One closing per staff member and day: wait for anyone closing the same day at the same moment.
  perform pg_advisory_xact_lock(hashtext('close_cashbox:' || me::text || ':' || p_date::text));
  if exists (select 1 from public.cash_closings c where c.staff_id = me and c.date = p_date) then
    raise exception 'already_closed' using errcode = 'P0001', detail = format('the cashbox of %s is already closed', p_date);
  end if;

  v_expected := public.cashbox_expected(me, p_date);

  -- Everything received needs a count.
  for m, by_currency in select * from jsonb_each(v_expected) loop
    for cur in select jsonb_object_keys(by_currency) loop
      if v_counted #> array[m, cur] is null then
        raise exception 'invalid_input' using errcode = 'P0001', detail = format('count %s in %s too', m, cur);
      end if;
    end loop;
  end loop;

  -- The difference for every method and currency on either side: counted − expected.
  for m, cur in
    select e.key, c.key from jsonb_each(v_expected) e, jsonb_each(e.value) c
    union
    select e.key, c.key from jsonb_each(v_counted) e, jsonb_each(e.value) c
  loop
    e_amt := coalesce((v_expected #>> array[m, cur])::numeric, 0);
    c_amt := coalesce((v_counted #>> array[m, cur])::numeric, 0);
    v_difference := jsonb_set(v_difference, array[m], coalesce(v_difference -> m, '{}') || jsonb_build_object(cur, (c_amt - e_amt)::numeric(14, 2)::text));
  end loop;

  insert into public.cash_closings (staff_id, date, expected, counted, difference, note)
  values (me, p_date, v_expected, v_counted, v_difference, nullif(btrim(p_note), ''))
  returning id, created_at into rid, closed_at;

  return jsonb_build_object('id', rid, 'date', p_date, 'expected', v_expected, 'counted', v_counted,
    'difference', v_difference, 'note', nullif(btrim(p_note), ''), 'at', closed_at);
end;
$$;

revoke execute on function
  public.cashbox_expected(uuid, date),
  public.cashbox(date, uuid),
  public.close_cashbox(date, jsonb, text)
from public, anon, authenticated, service_role;

grant execute on function public.cashbox(date, uuid), public.close_cashbox(date, jsonb, text) to authenticated;
