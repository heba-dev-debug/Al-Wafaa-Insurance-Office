-- 6.3 fix: a message sent when no reminder is waiting (outside the steps, or before the customer
-- agreed) wasn't tied to any reminder, so «انبعتت» didn't count it and the list still said
-- «الرسالة جاهزة اليوم». start_whatsapp now makes a 'manual' reminder for today in that case.

create or replace function public.start_whatsapp(p_follow_up uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  f record;
  v_phone text;
  v_consent boolean;
  v_name text;
  v_doc record;
  v_reminder uuid;
  v_text text;
  v_token text;
  v_attempt uuid;
  v_office text;
begin
  if public.current_staff_id() is null or not public.has_permission('followup') then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية المتابعة.');
  end if;
  if p_kind not in ('message', 'call') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'رسالة أو مكالمة بس.');
  end if;

  select * into f from public.follow_up_tasks where id = p_follow_up;
  if f.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'المتابعة مش موجودة.');
  end if;

  select c.full_name, c.whatsapp_consent into v_name, v_consent from public.customers c where c.id = f.customer_id;
  select ph.phone into v_phone from public.customer_phones ph
  where ph.customer_id = f.customer_id and ph.archived_at is null and ph.on_whatsapp is not false
  order by ph.is_primary desc, ph.created_at limit 1;
  if v_phone is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_phone', 'message', 'ما في رقم واتساب لهاد العميل. ضيفي رقم من ملفه.');
  end if;

  if p_kind = 'message' then
    if not v_consent then
      return jsonb_build_object('ok', false, 'code', 'forbidden',
        'message', 'العميل ما وافق على رسائل واتساب. اتصلي فيه بدل الرسالة.');
    end if;

    -- Today's reminder (or the latest one still waiting), or a text written now.
    select r.id, r.message_text into v_reminder, v_text
    from public.reminders r
    where r.subject_type = f.subject_type and r.subject_id = f.subject_id and r.status in ('ready', 'scheduled')
    order by r.scheduled_for desc limit 1;
    if v_text is null then
      select d.title, d.expires_on into v_doc from public.expiring_documents d
      where d.subject_type = f.subject_type and d.subject_id = f.subject_id;
      select o.name into v_office from public.office_settings o limit 1;
      v_text := public.reminder_text(v_name, v_doc.title, v_doc.expires_on, public.today_hebron(), v_office);
      -- A message outside the schedule still belongs to the document: it's a 'manual' reminder
      -- for today, so «انبعتت» counts it like any other (6.1, 6.5). One per day.
      insert into public.reminders (subject_type, subject_id, customer_id, step_key, scheduled_for, channel, status, message_text)
      values (f.subject_type, f.subject_id, f.customer_id, 'manual', public.today_hebron(), 'whatsapp', 'ready', v_text)
      on conflict (subject_type, subject_id, step_key, scheduled_for) do update set message_text = excluded.message_text
      returning id into v_reminder;
    end if;

    -- The confirmation link (D-23): 32 random bytes, URL-safe; only the sha256 is kept, for 30 days.
    v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
    insert into public.confirmation_links (subject_type, subject_id, customer_id, reminder_id, token_hash, expires_at)
    values (f.subject_type, f.subject_id, f.customer_id, v_reminder,
            encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '30 days');
  end if;

  insert into public.message_attempts (reminder_id, customer_id, phone, channel, kind, mode, staff_id, status)
  values (v_reminder, f.customer_id, v_phone, 'whatsapp', p_kind, 'manual', public.current_staff_id(), 'opened')
  returning id into v_attempt;

  return jsonb_build_object('ok', true, 'attempt_id', v_attempt, 'phone', v_phone, 'text', v_text, 'token', v_token);
end;
$$;
