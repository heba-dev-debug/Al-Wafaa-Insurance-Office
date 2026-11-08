-- 6.3 The WhatsApp buttons (D-22, D-23). Pressing «رسالة» or «مكالمة» on a follow-up:
--   start_whatsapp(follow_up, kind) logs the attempt and returns the phone; for a message also
--   the ready text (today's reminder, or one written now) and a new confirmation link token.
--   The app opens wa.me with them. Only the token's hash is kept (D-23); the token goes back
--   once, to be put in the message, and is never stored.
--   mark_whatsapp_sent(attempt) is «انبعتت»: the attempt and its reminder become sent, which
--   counts toward "two messages without an answer" (6.1, 6.5).
-- A customer without WhatsApp consent gets no message (D-22); a call is always allowed.

create function public.start_whatsapp(p_follow_up uuid, p_kind text)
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

-- «انبعتت»: the staff member says the message went out.
create function public.mark_whatsapp_sent(p_attempt uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
begin
  if public.current_staff_id() is null or not public.has_permission('followup') then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'ما عندك صلاحية المتابعة.');
  end if;
  select * into a from public.message_attempts where id = p_attempt and mode = 'manual' and kind = 'message' for update;
  if a.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'المحاولة مش موجودة.');
  end if;
  if a.status = 'opened' then
    update public.message_attempts set status = 'sent' where id = a.id;
  end if;
  if a.reminder_id is not null then
    update public.reminders set status = 'sent' where id = a.reminder_id and status in ('ready', 'scheduled');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.start_whatsapp(uuid, text), public.mark_whatsapp_sent(uuid) from public, anon;
grant execute on function public.start_whatsapp(uuid, text), public.mark_whatsapp_sent(uuid) to authenticated;
