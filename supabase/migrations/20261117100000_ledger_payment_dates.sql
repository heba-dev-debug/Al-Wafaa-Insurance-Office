-- 8.7 The office answered (17/11): in the receivables ledger, "التاريخ للتامين" (column C) is the
-- date of the customer's last payment, and the unnamed date columns after it are the earlier
-- payments, oldest first. (The file agrees: C is the latest date in 96% of the rows, the other
-- dates rise left to right, and the gaps between them are irregular, not yearly renewals.)
--
-- What changes: only the customer's notes say so. The debt-date column becomes
-- "آخر دفعة: dd/mm/yyyy" instead of its header, and the unnamed columns' line starts with
-- "دفعات أقدم:". The debt's due_on stays the last payment date, so "overdue days" on the
-- receivable reads as "days since the last payment" and the oldest go first in the lists.
-- Nothing in the money changes.

create or replace function public.import_notes(p_raw jsonb, p_fixes jsonb, p_mapping jsonb)
returns text
language plpgsql immutable parallel safe
set search_path = ''
as $$
declare
  parts text[] := '{}';
  loose text[] := '{}';
  ph record;
  v text;
  k record;
begin
  if p_fixes ? 'notes' then
    return public.import_value(p_raw, p_fixes, p_mapping, 'notes');
  end if;
  v := (public.import_split_name(public.import_value(p_raw, '{}', p_mapping, 'name'))).rest;
  if v is not null then
    parts := parts || v;
  end if;
  select * into ph from public.import_row_phones(p_raw, '{}', p_mapping);
  foreach v in array ph.other loop
    parts := parts || public.import_note_value(v);
  end loop;
  for k in
    select m.key, m.value as field, btrim(p_raw ->> m.key) as val
    from jsonb_each_text(p_mapping) m
    where m.value in ('notes', 'due_on') and nullif(btrim(p_raw ->> m.key), '') is not null
    order by m.key ~ '^عمود [0-9]+$', length(m.key), m.key
  loop
    if k.key ~ '^عمود [0-9]+$' then
      loose := loose || public.import_note_value(k.val);
    elsif k.field = 'due_on' then
      parts := parts || ('آخر دفعة: ' || public.import_note_value(k.val));
    else
      parts := parts || (k.key || ': ' || public.import_note_value(k.val));
    end if;
  end loop;
  if cardinality(loose) > 0 then
    parts := parts || ('دفعات أقدم: ' || array_to_string(loose, ' · '));
  end if;
  return nullif(array_to_string(parts, E'\n'), '');
end;
$$;

revoke execute on function public.import_notes(jsonb, jsonb, jsonb)
from public, anon, authenticated, service_role;
