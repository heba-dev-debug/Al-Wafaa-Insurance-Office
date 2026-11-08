-- 6.1 The reminder engine (D-18, D-21, D-22). Every morning at the office's send time
-- (office_settings.reminder_send_time, 09:00 Palestine time), generate_reminders():
--   1. for each live policy and license, makes the reminder for today's step, if there is one
--      (-7, -3, -1, 0 and after expiry every 3 days for 14, from its type's schedule);
--   2. opens a follow-up task for the staff from the first step on, and keeps it on today's list
--      every day after expiry until it's renewed or closed;
--   3. works out each open task's priority and its unanswered messages, and escalates after
--      office_settings.escalate_after_unanswered (2) without an answer;
--   4. closes everything for documents that were renewed or cancelled.
-- Running it twice on the same day changes nothing (the unique keys, and reminder_runs).
--
-- It doesn't send anything. Until the WhatsApp Cloud API is ready (6.9) a reminder is 'ready':
-- the staff see it with its text and send it with one press (6.3), which also adds the
-- confirmation link (6.6). The text never has an identity number or amounts (D-22).
-- A customer without WhatsApp consent, without a phone, or who has answered gets no message;
-- their follow-up task still opens, so someone calls them (D-21, D-22).

-- ---------------------------------------------------------------------------
-- Every document that expires, in one shape (D-18)
-- ---------------------------------------------------------------------------

create view public.expiring_documents with (security_invoker = true) as
select 'policy'::text as subject_type, p.id as subject_id, p.customer_id, p.status, p.expires_on,
       p.responsible_staff_id, t.reminder_schedule_id,
       format('بوليصة %s رقم %s', t.name, p.number) as title
from public.policies p
join public.insurance_types t on t.id = p.type_id
where p.archived_at is null
union all
select 'vehicle_license', l.id, l.customer_id, l.status, l.expires_on, l.responsible_staff_id, null::uuid,
       format('رخصة المركبة %s', v.plate)
from public.vehicle_licenses l
join public.vehicles v on v.id = l.vehicle_id
where l.archived_at is null
union all
select 'personal_license', l.id, l.customer_id, l.status, l.expires_on, l.responsible_staff_id, t.reminder_schedule_id,
       t.name
from public.personal_licenses l
join public.license_types t on t.id = l.type_id
where l.archived_at is null;

revoke all on public.expiring_documents from anon, authenticated;
grant select on public.expiring_documents to service_role;

-- ---------------------------------------------------------------------------
-- Priority (DATABASE.md): renewal asked for, then expired, then no answer, then the closest
-- ---------------------------------------------------------------------------

create function public.followup_priority(p_days_left integer, p_unanswered integer, p_renewal_requested boolean)
returns integer
language sql immutable parallel safe
set search_path = ''
as $$
  select (case when p_renewal_requested then 400 else 0 end)
       + (case when p_days_left < 0 then 300 when p_days_left = 0 then 250 else 0 end)
       + 100 * least(greatest(coalesce(p_unanswered, 0), 0), 2)
       + (30 - least(greatest(p_days_left, 0), 30))
$$;

-- ---------------------------------------------------------------------------
-- The message text (D-22): name, document, date. No identity number, no amounts.
-- ---------------------------------------------------------------------------

create function public.reminder_text(p_name text, p_title text, p_expires date, p_day date, p_office text)
returns text
language sql immutable
set search_path = ''
as $$
  select format('مرحبا %s، ', split_part(btrim(p_name), ' ', 1))
    || case
         when p_expires = p_day + 1 then format('%s بتنتهي بكرة، بتاريخ %s.', p_title, to_char(p_expires, 'DD/MM/YYYY'))
         when p_expires > p_day then
           format('%s بتنتهي بعد %s %s، بتاريخ %s.', p_title, p_expires - p_day,
                  case when p_expires - p_day <= 10 then 'أيام' else 'يوم' end,
                  to_char(p_expires, 'DD/MM/YYYY'))
         when p_expires = p_day then format('%s بتنتهي اليوم.', p_title)
         else format('%s انتهت بتاريخ %s.', p_title, to_char(p_expires, 'DD/MM/YYYY'))
       end
    || format(' للتجديد تواصل معنا. %s', p_office)
$$;

-- ---------------------------------------------------------------------------
-- Which runs happened (one per day), for the hourly job and the settings screen (6.8)
-- ---------------------------------------------------------------------------

create table public.reminder_runs (
  day date primary key,
  ran_at timestamptz not null default now(),
  result jsonb not null
);
alter table public.reminder_runs enable row level security;
create policy reminder_runs_select on public.reminder_runs for select to authenticated
  using ((select public.has_permission('followup')) or (select public.has_permission('settings')));
revoke all on public.reminder_runs from anon, authenticated;
grant select on public.reminder_runs to authenticated;
grant select, insert, update on public.reminder_runs to service_role;

-- ---------------------------------------------------------------------------
-- Closing a document's follow-up: renewed or cancelled (D-19, D-21)
-- ---------------------------------------------------------------------------

create function public.close_document_followup(p_type text, p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reminders
     set status = case when p_status = 'renewed' then 'renewed' else 'closed' end,
         stopped_reason = case when p_status = 'renewed' then 'الوثيقة انجددت' else 'الوثيقة انلغت' end
   where subject_type = p_type and subject_id = p_id and status in ('scheduled', 'ready');
  update public.follow_up_tasks
     set status = 'closed',
         close_reason = case when p_status = 'renewed' then 'renewed' else 'other' end,
         close_note = case when p_status = 'renewed' then null else 'الوثيقة انلغت' end
   where subject_type = p_type and subject_id = p_id and status <> 'closed';
  update public.confirmation_links
     set revoked_at = now()
   where subject_type = p_type and subject_id = p_id and revoked_at is null and answered is null;
end;
$$;

-- Right away when a policy or license is renewed or cancelled, not the next morning.
create function public.stop_followup_on_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('renewed', 'cancelled') and old.status is distinct from new.status then
    perform public.close_document_followup(
      case tg_table_name when 'policies' then 'policy' when 'vehicle_licenses' then 'vehicle_license' else 'personal_license' end,
      new.id, new.status);
  end if;
  return null;
end;
$$;

create trigger stop_followup after update of status on public.policies
  for each row execute function public.stop_followup_on_status();
create trigger stop_followup after update of status on public.vehicle_licenses
  for each row execute function public.stop_followup_on_status();
create trigger stop_followup after update of status on public.personal_licenses
  for each row execute function public.stop_followup_on_status();

-- ---------------------------------------------------------------------------
-- The engine
-- ---------------------------------------------------------------------------

create function public.generate_reminders(p_day date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, public.today_hebron());
  v_office text;
  v_escalate integer;
  v_default uuid;
  v_reminders integer := 0;
  v_opened integer := 0;
  v_escalated integer := 0;
  v_closed integer := 0;
  n integer;
begin
  select o.name, o.escalate_after_unanswered into v_office, v_escalate from public.office_settings o limit 1;
  select s.id into v_default from public.reminder_schedules s where s.is_default and s.archived_at is null;

  -- 4 first: anything renewed or cancelled that is still open (the trigger does this at once;
  -- this catches anything from before it, or written past it).
  with gone as (
    select f.subject_type, f.subject_id, d.status
    from public.follow_up_tasks f
    join public.expiring_documents d on d.subject_type = f.subject_type and d.subject_id = f.subject_id
    where f.status <> 'closed' and d.status in ('renewed', 'cancelled')
  )
  select count(*) into v_closed from gone g, lateral (select public.close_document_followup(g.subject_type, g.subject_id, g.status)) x;

  -- Today's step for each live document. A schedule's steps (that are on) before and on the day,
  -- then every after_every_days for after_max_days.
  create temporary table due_today on commit drop as
  with docs as (
    select d.*, (d.expires_on - v_day) as days_left,
           coalesce(s.id, ds.id) as schedule_id,
           coalesce(s.steps, ds.steps) as steps,
           coalesce(s.after_every_days, ds.after_every_days) as every,
           coalesce(s.after_max_days, ds.after_max_days) as max_after
    from public.expiring_documents d
    left join public.reminder_schedules s on s.id = d.reminder_schedule_id and s.is_active and s.archived_at is null
    left join public.reminder_schedules ds on ds.id = v_default
    where d.status in ('active', 'awaiting_renewal')
  ),
  first_step as (
    select d.subject_type, d.subject_id,
           coalesce((select min((x ->> 'offset')::int) from jsonb_array_elements(d.steps) x
                     where coalesce((x ->> 'enabled')::boolean, true)), 0) as first_offset
    from docs d
  )
  select d.subject_type, d.subject_id, d.customer_id, d.expires_on, d.days_left, d.title, d.responsible_staff_id,
         fs.first_offset,
         coalesce(
           (select x ->> 'key' from jsonb_array_elements(d.steps) x
            where coalesce((x ->> 'enabled')::boolean, true) and d.expires_on + (x ->> 'offset')::int = v_day
            limit 1),
           case when d.days_left < 0 and d.every > 0 and (-d.days_left) % d.every = 0 and -d.days_left <= d.max_after
                then 'after_' || (-d.days_left) end
         ) as step_key
  from docs d
  join first_step fs using (subject_type, subject_id)
  where d.days_left <= -fs.first_offset;   -- from the first step on

  -- 2. A follow-up task for each, if none is open. Assigned to whoever is responsible for the document.
  insert into public.follow_up_tasks (subject_type, subject_id, customer_id, assigned_to, due_on)
  select t.subject_type, t.subject_id, t.customer_id, t.responsible_staff_id, v_day
  from due_today t
  where not exists (
    select 1 from public.follow_up_tasks f
    where f.subject_type = t.subject_type and f.subject_id = t.subject_id and f.status <> 'closed'
  )
  on conflict do nothing;
  get diagnostics v_opened = row_count;

  -- 1. The reminder for today's step: only with consent, a phone, and no answer yet.
  insert into public.reminders (subject_type, subject_id, customer_id, step_key, scheduled_for, channel, status, message_text)
  select t.subject_type, t.subject_id, t.customer_id, t.step_key, v_day, 'whatsapp', 'ready',
         public.reminder_text(c.full_name, t.title, t.expires_on, v_day, v_office)
  from due_today t
  join public.customers c on c.id = t.customer_id
  where t.step_key is not null
    and c.whatsapp_consent and c.archived_at is null
    and exists (select 1 from public.customer_phones ph where ph.customer_id = c.id and ph.archived_at is null)
    and not exists (
      select 1 from public.follow_up_tasks f
      where f.subject_type = t.subject_type and f.subject_id = t.subject_id and f.status <> 'closed'
        and (f.customer_replied_at is not null or f.renewal_requested_at is not null)
    )
  on conflict (subject_type, subject_id, step_key, scheduled_for) do nothing;
  get diagnostics v_reminders = row_count;

  -- An unsent reminder from an earlier day is overtaken by today's: it stays as it was, the staff
  -- see the newest. (Nothing to do here; the screens show the latest per document.)

  -- 3. Each open task: messages sent since the last answer, the priority, and today's date once
  -- it's expired (D-21: the staff see it every day until renewal). A snooze ends on its date.
  update public.follow_up_tasks f
     set unanswered_count = x.unanswered,
         priority = public.followup_priority(x.days_left, x.unanswered, f.renewal_requested_at is not null),
         due_on = case when x.days_left < 0 and f.status <> 'snoozed' then greatest(f.due_on, v_day) else f.due_on end,
         status = case when f.status = 'snoozed' and f.due_on <= v_day then 'open' else f.status end
    from (
      select f2.id,
             d.expires_on - v_day as days_left,
             (select count(*) from public.reminders r
              where r.subject_type = f2.subject_type and r.subject_id = f2.subject_id
                and r.status in ('sent', 'delivered', 'read', 'no_reply')
                and (f2.customer_replied_at is null or r.updated_at > f2.customer_replied_at))::int as unanswered
      from public.follow_up_tasks f2
      join public.expiring_documents d on d.subject_type = f2.subject_type and d.subject_id = f2.subject_id
      where f2.status <> 'closed'
    ) x
   where f.id = x.id;

  update public.follow_up_tasks
     set status = 'escalated'
   where status in ('open', 'snoozed') and customer_replied_at is null and unanswered_count >= v_escalate;
  get diagnostics v_escalated = row_count;

  insert into public.reminder_runs (day, result)
  values (v_day, jsonb_build_object('reminders', v_reminders, 'tasks_opened', v_opened, 'escalated', v_escalated, 'closed', v_closed))
  on conflict (day) do update set ran_at = now(), result = excluded.result;

  drop table if exists due_today;
  return jsonb_build_object('day', v_day, 'reminders', v_reminders, 'tasks_opened', v_opened,
                            'escalated', v_escalated, 'closed', v_closed);
end;
$$;

-- The hourly job calls this: it runs once a day, at the first hour on or after the send time
-- (Palestine time, so summer time is right on its own, D-12).
create function public.run_reminders_if_due()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Hebron';
  v_send time;
begin
  select o.reminder_send_time into v_send from public.office_settings o limit 1;
  if v_now::time < coalesce(v_send, '09:00') then
    return jsonb_build_object('skipped', 'before the send time');
  end if;
  if exists (select 1 from public.reminder_runs r where r.day = v_now::date) then
    return jsonb_build_object('skipped', 'already ran today');
  end if;
  return public.generate_reminders(v_now::date);
end;
$$;

revoke execute on function
  public.generate_reminders(date),
  public.run_reminders_if_due(),
  public.close_document_followup(text, uuid, text),
  public.stop_followup_on_status(),
  public.reminder_text(text, text, date, date, text),
  public.followup_priority(integer, integer, boolean)
from public, anon, authenticated;
grant execute on function public.generate_reminders(date), public.run_reminders_if_due() to service_role;
grant execute on function public.followup_priority(integer, integer, boolean), public.reminder_text(text, text, date, date, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The schedule: every hour on the hour (UTC); the function decides if it's time.
-- Only where pg_cron exists (the server; the tests have no pg_cron).
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $job$ select cron.schedule('wafaa-reminders', '0 * * * *', 'select public.run_reminders_if_due()') $job$;
  end if;
end;
$$;
