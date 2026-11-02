-- 1.2 Normalizing names, phones and plates, for search, duplicates and the Excel import.
-- Decisions: D-13 (phones always with the country code), D-34 (Arabic search).
-- All immutable, so tables can store the result in a column or an index.

-- Arabic names: أ إ آ ٱ → ا، ة → ه، ى → ي, no diacritics or tatweel, Arabic digits → 0-9,
-- one space between words. So «أحمد عودة» and «احمد عوده» match.
create function public.normalize_ar(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
    translate(
      regexp_replace(lower(p), '[ً-ٰٟـ]', '', 'g'),
      'أإآٱىة٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
      'اااايه01234567890123456789'
    ),
    '\s+', ' ', 'g'
  )), '')
$$;

-- Phones to +<country><number>, or null when it can't be a phone (the import sends it to
-- review, D-31). Local numbers: 059/056 are Palestinian mobiles (+970), the other 05x are
-- Israeli mobiles (+972), and 02/04/08/09 landlines default to +970.
create function public.normalize_phone(p text)
returns text
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  d text;
begin
  if p is null then
    return null;
  end if;
  d := translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  -- Spaces, dashes, dots, brackets, slashes and invisible direction marks.
  d := regexp_replace(d, '[\s\-./()‎‏‪-‮]', '', 'g');
  if d ~ '^00' then
    d := '+' || substr(d, 3);
  end if;

  if d ~ '^\+' then
    null;
  elsif d ~ '^(970|972)0?[0-9]{8,9}$' then
    d := '+' || d;
  elsif d ~ '^05[69][0-9]{7}$' then
    d := '+970' || substr(d, 2);
  elsif d ~ '^05[0-9]{8}$' then
    d := '+972' || substr(d, 2);
  elsif d ~ '^5[69][0-9]{7}$' then
    d := '+970' || d;
  elsif d ~ '^5[0-9]{8}$' then
    d := '+972' || d;
  elsif d ~ '^0[2489][0-9]{7}$' then
    d := '+970' || substr(d, 2);
  else
    return null;
  end if;

  -- +970 0599… → +970 599… (the local 0 doesn't belong after the country code).
  d := regexp_replace(d, '^\+(970|972)0', '+\1');
  if not public.is_e164(d) then
    return null;
  end if;
  return d;
end;
$$;

-- Plates: digits only, so 7452195 finds 7-4521-95.
create function public.normalize_plate(p text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select nullif(regexp_replace(translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'), '')
$$;

grant execute on function public.normalize_ar(text), public.normalize_phone(text), public.normalize_plate(text)
  to authenticated, service_role;
