-- 6.4 The call result (D-21). After a call or message: what happened, the next step, its date and
-- a note. One function saves the contact log and moves the follow-up on, all or nothing:
--
--   outcome            → the task                                    automatic messages
--   will_renew         → waits for the renewal until the date        stop (the customer answered)
--   no_answer          → back on the list on the date                go on
--   remind_later       → back on the list on the date                stop (the customer answered)
--   renewed_elsewhere  → closed (renewed_elsewhere)                  stop
--   declined           → closed (declined)                           stop
--   wrong_number       → closed (wrong_number)                       stop
--
-- The next step can change that: «اتصال ثاني» / «انتظار التجديد» keep it open until the date,
-- «تحويل للمدير» escalates it, «إغلاق الحالة» closes it (with the note as the reason).
-- Security invoker: RLS and the column grants decide (followup).

create function public.save_contact_result(p jsonb)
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
         due_on = case when v_close is null then v_on else due_on end,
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

revoke execute on function public.save_contact_result(jsonb) from public, anon;
grant execute on function public.save_contact_result(jsonb) to authenticated;
