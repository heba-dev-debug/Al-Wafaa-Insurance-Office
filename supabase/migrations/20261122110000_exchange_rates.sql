-- Exchange rates, renewed every day (D-49, 22/11/2026). The office works in shekels, dinars and
-- dollars (D-14). Every morning the server records the Bank of Israel's rate for the dollar and the
-- dinar ("bank"); staff with finance confirm it or type the office's own rate for the day
-- ("office", what the money changers give). The office's rate of the day wins, else the latest
-- bank rate. Rates are kept by date and never changed: a correction archives the day's rate with
-- its reason and adds the new one. Debts and payments keep their own currency (D-14): the rates
-- only work out equivalents, in the database (D-36), rounded to the agora.

create table public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  rate_on date not null,
  currency char(3) not null check (currency in ('USD', 'JOD')),
  -- Shekels for one unit of the currency.
  ils_per_unit numeric(14, 6) not null check (ils_per_unit > 0 and ils_per_unit < 100),
  source text not null check (source in ('bank', 'office')),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text
);

create unique index exchange_rates_one_a_day on public.exchange_rates (rate_on, currency, source) where archived_at is null;
create index exchange_rates_latest_idx on public.exchange_rates (currency, rate_on desc) where archived_at is null;

select public.setup_data_table('public.exchange_rates');

-- A rate is never edited, only archived (with its reason).
create function public.exchange_rates_no_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.rate_on, new.currency, new.ils_per_unit, new.source) is distinct from (old.rate_on, old.currency, old.ils_per_unit, old.source)
     or old.archived_at is not null then
    raise exception 'a rate is never changed: archive it and add the right one' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger no_edit before update on public.exchange_rates
  for each row execute function public.exchange_rates_no_edit();

create policy exchange_rates_select on public.exchange_rates for select to authenticated
  using ((select public.current_staff_id()) is not null);
revoke all on public.exchange_rates from authenticated;
grant select on public.exchange_rates to authenticated;
grant select, insert, update on public.exchange_rates to service_role;

-- The office's rate for a day (today by default). Typing it again the same day replaces it.
create function public.set_office_rate(p_currency text, p_rate numeric, p_on date default null)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  d date := coalesce(p_on, public.today_hebron());
  rid uuid;
begin
  if not public.has_permission('finance') then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'needs the finance permission';
  end if;
  if p_currency is null or p_currency not in ('USD', 'JOD') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'USD or JOD';
  end if;
  if p_rate is null or p_rate <= 0 or p_rate >= 100 or p_rate <> round(p_rate, 6) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the rate is above 0, under 100, at most 6 decimals';
  end if;
  if d > public.today_hebron() or d < public.today_hebron() - 30 then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a rate for today or the last 30 days';
  end if;
  update public.exchange_rates
     set archived_at = now(), archive_reason = format('تصحيح السعر لـ %s', p_rate)
   where rate_on = d and currency = p_currency and source = 'office' and archived_at is null;
  insert into public.exchange_rates (rate_on, currency, ils_per_unit, source)
  values (d, p_currency, p_rate, 'office')
  returning id into rid;
  return rid;
end;
$$;

-- The bank's rates (the morning job, with the secret key): {"USD": 3.326, "JOD": 4.6915}.
-- Once a day per currency; the same day again changes nothing.
create function public.record_bank_rates(p_on date, p_rates jsonb)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  k text;
  v text;
  n integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'the server only';
  end if;
  if p_on is null or p_on > public.today_hebron() or p_rates is null or jsonb_typeof(p_rates) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a date up to today and an object of rates';
  end if;
  for k, v in select * from jsonb_each_text(p_rates) loop
    continue when k not in ('USD', 'JOD') or v !~ '^\d{1,2}(\.\d{1,6})?$' or v::numeric <= 0;
    insert into public.exchange_rates (rate_on, currency, ils_per_unit, source)
    values (p_on, k, v::numeric, 'bank')
    on conflict (rate_on, currency, source) where archived_at is null do nothing;
    if found then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Today's rates: the office's of today if confirmed, else the latest bank rate; both shown.
create function public.current_exchange_rates()
returns table (
  currency text, ils_per_unit numeric, source text, rate_on date,
  bank_rate numeric, bank_on date, office_rate numeric, confirmed_today boolean
)
language sql stable security invoker
set search_path = ''
as $$
  with c(code) as (values ('USD'), ('JOD')),
  bank as (
    select distinct on (x.currency) x.currency, x.ils_per_unit, x.rate_on
    from public.exchange_rates x where x.source = 'bank' and x.archived_at is null
    order by x.currency, x.rate_on desc
  ),
  office as (
    select distinct on (x.currency) x.currency, x.ils_per_unit, x.rate_on
    from public.exchange_rates x where x.source = 'office' and x.archived_at is null and x.rate_on <= public.today_hebron()
    order by x.currency, x.rate_on desc
  )
  select c.code,
    case when o.rate_on = public.today_hebron() then o.ils_per_unit else coalesce(b.ils_per_unit, o.ils_per_unit) end,
    case when o.rate_on = public.today_hebron() then 'office' when b.currency is not null then 'bank' when o.currency is not null then 'office' end,
    case when o.rate_on = public.today_hebron() then o.rate_on else coalesce(b.rate_on, o.rate_on) end,
    b.ils_per_unit, b.rate_on, o.ils_per_unit, coalesce(o.rate_on = public.today_hebron(), false)
  from c
  left join bank b on b.currency = c.code
  left join office o on o.currency = c.code
  order by c.code desc
$$;

-- An amount in another currency at today's rates, to the agora. Nothing is saved.
create function public.convert_amount(p_amount numeric, p_from text, p_to text)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  r_from numeric;
  r_to numeric;
  result numeric(14, 2);
begin
  if public.current_staff_id() is null then
    raise exception 'forbidden' using errcode = 'P0001', detail = 'staff only';
  end if;
  if p_amount is null or p_amount < 0 or p_amount >= 1e12 or p_amount <> round(p_amount, 2) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'an amount with at most two decimals';
  end if;
  if p_from not in ('ILS', 'USD', 'JOD') or p_to not in ('ILS', 'USD', 'JOD') then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'ILS, USD or JOD';
  end if;
  r_from := case when p_from = 'ILS' then 1 else (select x.ils_per_unit from public.current_exchange_rates() x where x.currency = p_from) end;
  r_to := case when p_to = 'ILS' then 1 else (select x.ils_per_unit from public.current_exchange_rates() x where x.currency = p_to) end;
  if r_from is null or r_to is null then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'no rate yet for this currency';
  end if;
  result := round(p_amount * r_from / r_to, 2);
  return jsonb_build_object('amount', result::text, 'from', p_from, 'to', p_to,
    'rate', round(r_from / r_to, 6)::text);
end;
$$;

revoke execute on function public.set_office_rate(text, numeric, date), public.current_exchange_rates(), public.convert_amount(numeric, text, text) from public, anon;
grant execute on function public.set_office_rate(text, numeric, date), public.current_exchange_rates(), public.convert_amount(numeric, text, text) to authenticated, service_role;
revoke execute on function public.record_bank_rates(date, jsonb) from public, anon, authenticated;
grant execute on function public.record_bank_rates(date, jsonb) to service_role;
