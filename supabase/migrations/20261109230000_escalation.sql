-- 6.5 Escalation (D-21): «التحويل للمسؤول بعد رسالتين بدون رد، والمتأخر للمدير».
--
-- 1. Two messages without an answer (office_settings.escalate_after_unanswered) → 'escalated',
--    for whoever is responsible. The engine already does this (6.1); escalated_at now records
--    when, set by a trigger whatever made it escalated.
-- 2. Late → the manager: a case still open whose document expired manager_after_days ago
--    (office_settings, 3 by default), or that was escalated that long ago, with no contact
--    logged in that time, is assigned to the manager (manager_escalated_at). Once only.
-- 3. «تحويل للمدير» in the call result (6.4) now assigns it to the manager too.
--
-- The manager is the office's first active owner (office_manager_id()).
-- run_reminders_if_due() runs the late check right after the reminders, every morning.

alter table public.follow_up_tasks
  add column escalated_at timestamptz,
  add column manager_escalated_at timestamptz;

alter table public.office_settings
  add column manager_after_days integer not null default 3 check (manager_after_days between 1 and 30);

grant update (manager_escalated_at) on public.follow_up_tasks to authenticated;

-- When a follow-up becomes escalated, by the engine or by a person.
create function public.stamp_escalation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'escalated' and old.status is distinct from 'escalated' then
    new.escalated_at := now();
  end if;
  return new;
end;
$$;

create trigger stamp_escalation before update of status on public.follow_up_tasks
  for each row execute function public.stamp_escalation();

-- The office's manager: the first active owner. Staff can't read other staff rows (RLS), so this
-- answers only that one id.
create function public.office_manager_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select s.id from public.staff s
  where s.role = 'owner' and s.is_active and s.archived_at is null
  order by s.created_at limit 1
$$;

-- The late check (2). Returns how many went to the manager.
create function public.escalate_late_followups(p_day date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, public.today_hebron());
  v_after integer;
  v_manager uuid := public.office_manager_id();
  n integer;
begin
  if v_manager is null then
    return 0;
  end if;
  select coalesce(o.manager_after_days, 3) into v_after from public.office_settings o limit 1;

  update public.follow_up_tasks f
     set assigned_to = v_manager,
         status = 'escalated',
         manager_escalated_at = now()
    from public.expiring_documents d
   where d.subject_type = f.subject_type and d.subject_id = f.subject_id
     and f.status <> 'closed'
     and f.manager_escalated_at is null
     and f.customer_replied_at is null
     and (d.expires_on <= v_day - v_after
          or (f.escalated_at is not null and (f.escalated_at at time zone 'Asia/Hebron')::date <= v_day - v_after))
     and not exists (
       select 1 from public.contact_logs l
       where l.follow_up_id = f.id and (l.at at time zone 'Asia/Hebron')::date > v_day - v_after
     );
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.run_reminders_if_due()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Hebron';
  v_send time;
  v_result jsonb;
  v_late integer;
begin
  select o.reminder_send_time into v_send from public.office_settings o limit 1;
  if v_now::time < coalesce(v_send, '09:00') then
    return jsonb_build_object('skipped', 'before the send time');
  end if;
  if exists (select 1 from public.reminder_runs r where r.day = v_now::date) then
    return jsonb_build_object('skipped', 'already ran today');
  end if;
  v_result := public.generate_reminders(v_now::date);
  v_late := public.escalate_late_followups(v_now::date);
  update public.reminder_runs set result = result || jsonb_build_object('to_manager', v_late) where day = v_now::date;
  return v_result || jsonb_build_object('to_manager', v_late);
end;
$$;

create or replace function public.save_contact_result(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  f record;
  v_outcome text := p ->> 'outcome';
  v_next text := coalesce(nullif(p ->> 'next_step', ''), 'default');
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'whatsapp_call');
  v_note text := nullif(btrim(p ->> 'note'), '');
  v_on date;
  v_today date := public.today_hebron();
  v_replied boolean;
  v_close text;
  v_status text;
begin
  if public.current_staff_id() is null or not public.has_permission('followup') then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية المتابعة.');
  end if;
  if v_outcome is null or v_outcome not in ('will_renew', 'no_answer', 'remind_later', 'renewed_elsewhere', 'declined', 'wrong_number') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'outcome', 'message', 'اختاري شو صار بالاتصال.');
  end if;
  if v_next not in ('default', 'wait_renewal', 'call_again', 'escalate', 'close') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'next_step', 'message', 'الخطوة الجاية مش معروفة.');
  end if;
  if v_kind not in ('whatsapp_call', 'whatsapp_message', 'phone', 'visit') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'kind', 'message', 'نوع التواصل مش معروف.');
  end if;
  if length(coalesce(v_note, '')) > 1000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'note', 'message', 'الملاحظات طويلة كثير.');
  end if;
  begin
    v_on := nullif(p ->> 'next_on', '')::date;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'next_on', 'message', 'التاريخ مش مفهوم.');
  end;

  select * into f from public.follow_up_tasks where id = (p ->> 'follow_up_id')::uuid for update;
  if f.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'المتابعة مش موجودة.');
  end if;
  if f.status = 'closed' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'هاي المتابعة مسكّرة من قبل.');
  end if;

  v_replied := v_outcome in ('will_renew', 'remind_later', 'renewed_elsewhere', 'declined');
  v_close := case v_outcome when 'renewed_elsewhere' then 'renewed_elsewhere' when 'declined' then 'declined'
                            when 'wrong_number' then 'wrong_number' end;
  if v_next = 'close' and v_close is null then
    if v_note is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'note', 'message', 'اكتبي ليش الحالة بتتسكّر.');
    end if;
    v_close := 'other';
  end if;
  if v_close is not null and v_next in ('wait_renewal', 'call_again') then
    v_close := null;
  end if;

  -- A date for anything that stays open: the one chosen, or a sensible default.
  if v_close is null then
    v_on := coalesce(v_on, case v_outcome when 'no_answer' then v_today + 1 when 'will_renew' then v_today + 3 else null end);
    if v_on is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'next_on', 'message', 'اختاري موعد المتابعة.');
    end if;
    if v_on < v_today then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'field', 'next_on', 'message', 'موعد المتابعة لازم يكون من اليوم وطالع.');
    end if;
  end if;

  insert into public.contact_logs (follow_up_id, customer_id, kind, outcome, next_step, next_on, note)
  values (f.id, f.customer_id, v_kind, v_outcome, nullif(v_next, 'default'), case when v_close is null then v_on end, v_note);

  v_status := case
    when v_close is not null then 'closed'
    when v_next = 'escalate' then 'escalated'
    when v_on > v_today then 'snoozed'
    else 'open'
  end;

  update public.follow_up_tasks
     set status = v_status,
         -- «تحويل للمدير»: the manager gets it (6.5).
         assigned_to = case when v_next = 'escalate' then coalesce(public.office_manager_id(), assigned_to) else assigned_to end,
         manager_escalated_at = case when v_next = 'escalate' then now() else manager_escalated_at end,
         -- Escalated: on the manager's list today, not on the outcome's date.
         due_on = case when v_next = 'escalate' then v_today when v_close is null then v_on else due_on end,
         close_reason = v_close,
         close_note = case when v_close = 'other' then v_note end,
         customer_replied_at = case when v_replied then coalesce(customer_replied_at, now()) else customer_replied_at end
   where id = f.id;

  -- The customer answered, or the case is closed: the messages waiting stop (D-21).
  if v_replied or v_close is not null then
    update public.reminders
       set status = 'contacted', stopped_reason = 'تم التواصل مع العميل'
     where subject_type = f.subject_type and subject_id = f.subject_id and status in ('scheduled', 'ready');
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'next_on', case when v_close is null then v_on end);
end;
$$;

-- followup_queue gets «للمدير» at the end of each row (6.2 → 6.5).
drop function public.followup_queue(text, boolean, integer, integer);
create function public.followup_queue(
  p_filter text default 'all',
  p_mine boolean default false,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid,
  customer_id uuid,
  customer_number text,
  customer_name text,
  phone text,
  whatsapp_consent boolean,
  subject_type text,
  subject_id uuid,
  kind_label text,
  detail text,
  expires_on date,
  days_left integer,
  status text,
  priority integer,
  unanswered integer,
  replied boolean,
  renewal_requested boolean,
  messages_sent integer,
  last_contact_at timestamptz,
  last_outcome text,
  assigned_to uuid,
  assigned_name text,
  total bigint,
  manager_escalated boolean
)
language sql stable security invoker
set search_path = ''
as $$
  with today as (select public.today_hebron() as d),
  q as (
    select f.*, d.kind_label, d.detail, d.expires_on, (d.expires_on - t.d) as days_left
    from public.follow_up_tasks f
    join public.expiring_documents d on d.subject_type = f.subject_type and d.subject_id = f.subject_id
    cross join today t
    where f.status <> 'closed'
      and f.due_on <= t.d
      and (not p_mine or f.assigned_to = (select public.current_staff_id()))
      and case p_filter
            when 'expired' then d.expires_on < t.d
            when 'no_reply' then f.unanswered_count > 0 and f.customer_replied_at is null
            when 'expiring' then d.expires_on >= t.d
            when 'renew' then f.renewal_requested_at is not null
            when 'escalated' then f.status = 'escalated'
            else true
          end
  ),
  total as (select count(*) as n from q),
  page as (
    select * from q
    order by q.priority desc, q.expires_on, q.id
    offset (greatest(p_page, 1) - 1) * least(greatest(p_page_size, 1), 100)
    limit least(greatest(p_page_size, 1), 100)
  )
  select pg.id, pg.customer_id, c.number, c.full_name,
         (select ph.phone from public.customer_phones ph
          where ph.customer_id = c.id and ph.archived_at is null
          order by ph.is_primary desc, ph.created_at limit 1),
         c.whatsapp_consent,
         pg.subject_type, pg.subject_id, pg.kind_label, pg.detail, pg.expires_on, pg.days_left,
         pg.status, pg.priority, pg.unanswered_count,
         pg.customer_replied_at is not null, pg.renewal_requested_at is not null,
         (select count(*)::int from public.reminders r
          where r.subject_type = pg.subject_type and r.subject_id = pg.subject_id
            and r.status in ('sent', 'delivered', 'read', 'no_reply', 'confirmed', 'renewal_requested')),
         lc.at, lc.outcome,
         pg.assigned_to, public.staff_name(pg.assigned_to),
         tt.n,
         pg.manager_escalated_at is not null
  from page pg
  cross join total tt
  join public.customers c on c.id = pg.customer_id
  left join lateral (
    select l.at, l.outcome from public.contact_logs l where l.follow_up_id = pg.id order by l.at desc limit 1
  ) lc on true
  order by pg.priority desc, pg.expires_on, pg.id
$$;


revoke execute on function public.followup_queue(text, boolean, integer, integer) from public, anon;
grant execute on function public.followup_queue(text, boolean, integer, integer) to authenticated, service_role;

revoke execute on function public.stamp_escalation(), public.escalate_late_followups(date) from public, anon, authenticated;
grant execute on function public.escalate_late_followups(date) to service_role;
revoke execute on function public.office_manager_id() from public, anon;
grant execute on function public.office_manager_id() to authenticated, service_role;
