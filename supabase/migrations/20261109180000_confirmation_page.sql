-- 6.6 The confirmation page /r/[token] (D-23): the customer opens the link from the WhatsApp
-- message and answers «استلمت» or «بدي أجدد».
--
-- Both functions are for the server only (service_role), like invite_lookup (3.5): the page is
-- public, so it reads through the secret key and never exposes a table. The token is hashed
-- here and compared with token_hash; it's never stored. A link stops after 30 days, when the
-- document is renewed or closed (revoked_at), and answers only once.
--
-- Any answer counts as the customer answering: the automatic messages stop (D-21).
-- «بدي أجدد» also puts a high-priority follow-up on today's list for whoever is responsible.
-- The page shows no identity number and no amounts (D-23).

create function public.confirmation_lookup(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l record;
  d record;
  v_name text;
  o record;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,60}$' then
    return jsonb_build_object('state', 'not_found');
  end if;
  select * into l from public.confirmation_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if l.id is null then
    return jsonb_build_object('state', 'not_found');
  end if;

  select o2.name, o2.whatsapp, o2.phones into o from public.office_settings o2 limit 1;
  if l.revoked_at is not null or l.expires_at < now() then
    return jsonb_build_object('state', 'expired', 'office', o.name, 'office_whatsapp', coalesce(o.whatsapp, o.phones[1]));
  end if;

  select x.kind_label, x.detail, x.expires_on into d from public.expiring_documents x
  where x.subject_type = l.subject_type and x.subject_id = l.subject_id;
  select split_part(btrim(c.full_name), ' ', 1) into v_name from public.customers c where c.id = l.customer_id;

  return jsonb_build_object(
    'state', 'ok',
    'first_name', v_name,
    'document', d.kind_label,
    'detail', d.detail,
    'expires_on', d.expires_on,
    'days_left', d.expires_on - public.today_hebron(),
    'answered', l.answered,
    'office', o.name,
    'office_whatsapp', coalesce(o.whatsapp, o.phones[1])
  );
end;
$$;

create function public.confirm_by_token(p_token text, p_answer text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  v_task uuid;
  v_responsible uuid;
  v_expires date;
  v_today date := public.today_hebron();
begin
  if p_answer is null or p_answer not in ('received', 'renew') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,60}$' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into l from public.confirmation_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  for update;
  if l.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if l.revoked_at is not null or l.expires_at < now() then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  -- Once only: a second press shows the first answer.
  if l.answered is not null then
    return jsonb_build_object('ok', true, 'answered', l.answered, 'already', true);
  end if;

  update public.confirmation_links set answered = p_answer, answered_at = now() where id = l.id;

  if l.reminder_id is not null then
    update public.reminders
       set status = case when p_answer = 'renew' then 'renewal_requested' else 'confirmed' end
     where id = l.reminder_id;
  end if;
  -- The customer answered: anything still waiting to be sent stops.
  update public.reminders
     set status = 'confirmed', stopped_reason = 'العميل ردّ على رابط التأكيد'
   where subject_type = l.subject_type and subject_id = l.subject_id and status in ('scheduled', 'ready');

  select d.expires_on, d.responsible_staff_id into v_expires, v_responsible
  from public.expiring_documents d where d.subject_type = l.subject_type and d.subject_id = l.subject_id;

  select f.id into v_task from public.follow_up_tasks f
  where f.subject_type = l.subject_type and f.subject_id = l.subject_id and f.status <> 'closed'
  for update;

  if v_task is null and p_answer = 'renew' then
    insert into public.follow_up_tasks (subject_type, subject_id, customer_id, assigned_to, due_on)
    values (l.subject_type, l.subject_id, l.customer_id, v_responsible, v_today)
    returning id into v_task;
  end if;

  if v_task is not null then
    update public.follow_up_tasks
       set customer_replied_at = coalesce(customer_replied_at, now()),
           renewal_requested_at = case when p_answer = 'renew' then now() else renewal_requested_at end,
           status = case when p_answer = 'renew' and status = 'snoozed' then 'open' else status end,
           due_on = case when p_answer = 'renew' then least(due_on, v_today) else due_on end,
           priority = public.followup_priority(coalesce(v_expires - v_today, 0), unanswered_count, p_answer = 'renew' or renewal_requested_at is not null)
     where id = v_task;
  end if;

  return jsonb_build_object('ok', true, 'answered', p_answer, 'already', false);
end;
$$;

revoke execute on function public.confirmation_lookup(text), public.confirm_by_token(text, text) from public, anon, authenticated;
grant execute on function public.confirmation_lookup(text), public.confirm_by_token(text, text) to service_role;
