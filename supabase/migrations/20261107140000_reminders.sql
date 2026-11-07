-- 1.9 Reminders, follow-up and confirmation links (R-6, R-7).
-- Decisions: D-18 (policies and licenses are "documents that expire", one engine for all),
-- D-21 (the reminder steps, in a table the manager edits), D-22 (WhatsApp only, message or call;
-- SMS built but off), D-23 (a confirmation link in every message, only its hash kept).
--
-- This migration is the tables and their rights. The daily engine that fills them is 6.1
-- (generate_reminders + pg_cron), the confirmation page is 6.6, and the screens are 6.2-6.8.
--
-- A "subject" is one document: subject_type 'policy' | 'vehicle_license' | 'personal_license'
-- and its id. There is no foreign key across three tables, so check_subject() makes sure the
-- document exists and belongs to the customer.
--
-- Rights: the followup permission reads and works the follow-up (office and followup have it);
-- settings edits the schedules. Reminders and confirmation links are written by the engine and
-- the server functions, never typed in.

-- ---------------------------------------------------------------------------
-- Reminder schedules (D-21)
-- ---------------------------------------------------------------------------

create table public.reminder_schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 80),
  -- The steps before and on the day: [{"offset": -7, "key": "first", "enabled": true}, …].
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  -- After it expires: a message every after_every_days, for after_max_days at most (D-21: 3 and 14).
  after_every_days integer not null default 3 check (after_every_days between 1 and 30),
  after_max_days integer not null default 14 check (after_max_days between 0 and 90),
  -- The one used when a type has none (and for vehicle licenses, which have no type).
  is_default boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  archived_at timestamptz,
  archived_by uuid references public.staff (id),
  archive_reason text,
  constraint reminder_schedules_default_is_active check (not is_default or (is_active and archived_at is null))
);
create unique index reminder_schedules_one_default on public.reminder_schedules (is_default) where is_default;

-- Each step: an offset in days (-60 … 0), a key, and on or off. Keys are unique in a schedule.
create function public.check_reminder_steps()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  s jsonb;
  keys text[] := '{}';
begin
  for s in select * from jsonb_array_elements(new.steps) loop
    if jsonb_typeof(s) <> 'object'
       or coalesce(s ->> 'offset', '') !~ '^-?\d{1,2}$' or (s ->> 'offset')::int not between -60 and 0
       or coalesce(s ->> 'key', '') !~ '^[a-z_]{2,20}$'
       or (s ? 'enabled' and jsonb_typeof(s -> 'enabled') <> 'boolean') then
      raise exception 'invalid_input' using errcode = 'P0001',
        detail = 'each step is {"offset": -60..0, "key": "a_z", "enabled": true|false}';
    end if;
    if (s ->> 'key') = any (keys) then
      raise exception 'invalid_input' using errcode = 'P0001', detail = format('step %s is there twice', s ->> 'key');
    end if;
    keys := keys || (s ->> 'key');
  end loop;
  return new;
end;
$$;

create trigger check_reminder_steps before insert or update of steps on public.reminder_schedules
  for each row execute function public.check_reminder_steps();

select public.setup_data_table('public.reminder_schedules');

-- The office's schedule (D-21): 7, 3 and 1 days before, the day itself, then every 3 days for 14.
insert into public.reminder_schedules (name, steps, after_every_days, after_max_days, is_default)
values (
  'الافتراضي',
  '[{"offset": -7, "key": "first", "enabled": true},
    {"offset": -3, "key": "reminder", "enabled": true},
    {"offset": -1, "key": "last", "enabled": true},
    {"offset": 0, "key": "today", "enabled": true}]',
  3, 14, true
);

-- The foreign keys insurance_types and license_types were waiting for (1.5, 1.6).
alter table public.insurance_types
  add constraint insurance_types_reminder_schedule_fk foreign key (reminder_schedule_id) references public.reminder_schedules (id);
alter table public.license_types
  add constraint license_types_reminder_schedule_fk foreign key (reminder_schedule_id) references public.reminder_schedules (id);

-- ---------------------------------------------------------------------------
-- Which document, and is it this customer's?
-- ---------------------------------------------------------------------------

create function public.subject_customer(p_type text, p_id uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select case p_type
    when 'policy' then (select customer_id from public.policies where id = p_id)
    when 'vehicle_license' then (select customer_id from public.vehicle_licenses where id = p_id)
    when 'personal_license' then (select customer_id from public.personal_licenses where id = p_id)
  end
$$;

-- As the database owner: it looks the document up in tables the person may not read (followup
-- has no finance, say), and calls subject_customer(), which staff can't call directly.
create function public.check_subject()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and n ->> 'subject_type' = to_jsonb(old) ->> 'subject_type'
     and n ->> 'subject_id' = to_jsonb(old) ->> 'subject_id' and n ->> 'customer_id' = to_jsonb(old) ->> 'customer_id' then
    return new;
  end if;
  if public.subject_customer(n ->> 'subject_type', (n ->> 'subject_id')::uuid) is distinct from (n ->> 'customer_id')::uuid then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the document is missing or belongs to another customer';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reminders: one row per step per document (D-21)
-- ---------------------------------------------------------------------------

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check (subject_type in ('policy', 'vehicle_license', 'personal_license')),
  subject_id uuid not null,
  customer_id uuid not null references public.customers (id),
  -- first | reminder | last | today | after_3 | after_6 … (the schedule's keys, then after_N).
  step_key text not null check (step_key ~ '^[a-z_0-9]{2,20}$'),
  scheduled_for date not null,
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'sms')),
  status text not null default 'scheduled' check (status in (
    'scheduled', 'ready', 'sent', 'delivered', 'read', 'confirmed', 'renewal_requested',
    'failed', 'no_reply', 'escalated', 'contacted', 'renewed', 'declined', 'closed'
  )),
  -- The text as it was (or will be) sent; never an identity number or detailed amounts (D-22).
  message_text text check (message_text is null or length(message_text) <= 1000),
  stopped_reason text check (stopped_reason is null or length(stopped_reason) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id)
);
-- Never two messages for the same step (the engine can run twice safely).
create unique index reminders_one_per_step on public.reminders (subject_type, subject_id, step_key, scheduled_for);
create index reminders_due_idx on public.reminders (scheduled_for, status);
create index reminders_subject_idx on public.reminders (subject_type, subject_id);
create index reminders_customer_idx on public.reminders (customer_id);

create trigger check_subject before insert or update on public.reminders
  for each row execute function public.check_subject();
select public.setup_data_table('public.reminders');

-- ---------------------------------------------------------------------------
-- Follow-up tasks: one open task per document, for the staff (D-21)
-- ---------------------------------------------------------------------------

create table public.follow_up_tasks (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check (subject_type in ('policy', 'vehicle_license', 'personal_license')),
  subject_id uuid not null,
  customer_id uuid not null references public.customers (id),
  assigned_to uuid references public.staff (id),
  -- Worked out by followup_priority() (6.1): expired first, then no reply, then the closest.
  priority integer not null default 0,
  due_on date not null,
  status text not null default 'open' check (status in ('open', 'snoozed', 'escalated', 'closed')),
  close_reason text check (close_reason is null or close_reason in (
    'renewed', 'declined', 'renewed_elsewhere', 'sold', 'wrong_number', 'other'
  )),
  close_note text check (close_note is null or length(close_note) <= 500),
  -- Messages sent without an answer; two of them → escalated (office_settings.escalate_after_unanswered).
  unanswered_count integer not null default 0 check (unanswered_count >= 0),
  -- Once the customer answers, the automatic messages stop (D-21).
  customer_replied_at timestamptz,
  -- From "بدي أجدد" on the confirmation link (D-23).
  renewal_requested_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint follow_up_tasks_closed_has_reason check ((status = 'closed') = (close_reason is not null)),
  constraint follow_up_tasks_other_has_note check (close_reason is distinct from 'other' or length(btrim(coalesce(close_note, ''))) > 0)
);
create unique index follow_up_tasks_one_open on public.follow_up_tasks (subject_type, subject_id) where status <> 'closed';
create index follow_up_tasks_queue_idx on public.follow_up_tasks (assigned_to, status, priority desc) where status <> 'closed';
create index follow_up_tasks_due_idx on public.follow_up_tasks (due_on) where status <> 'closed';
create index follow_up_tasks_customer_idx on public.follow_up_tasks (customer_id);

-- A closed task stays closed (a new one opens if needed).
create function public.guard_follow_up()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'closed' and new.status <> 'closed' then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'a closed follow-up stays closed';
  end if;
  return new;
end;
$$;

create trigger guard_follow_up before update on public.follow_up_tasks
  for each row execute function public.guard_follow_up();
create trigger check_subject before insert or update on public.follow_up_tasks
  for each row execute function public.check_subject();
select public.setup_data_table('public.follow_up_tasks');

-- ---------------------------------------------------------------------------
-- Contact log: every call or message and what came of it (R-7). Never changed.
-- ---------------------------------------------------------------------------

create table public.contact_logs (
  id uuid primary key default gen_random_uuid(),
  follow_up_id uuid references public.follow_up_tasks (id),
  customer_id uuid not null references public.customers (id),
  staff_id uuid references public.staff (id),
  kind text not null check (kind in ('whatsapp_call', 'whatsapp_message', 'phone', 'visit')),
  outcome text not null check (outcome in (
    'will_renew', 'no_answer', 'remind_later', 'renewed_elsewhere', 'declined', 'wrong_number'
  )),
  next_step text check (next_step is null or length(next_step) <= 200),
  next_on date,
  note text check (note is null or length(note) <= 1000),
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id)
);
create index contact_logs_follow_up_idx on public.contact_logs (follow_up_id, at desc);
create index contact_logs_customer_idx on public.contact_logs (customer_id, at desc);

-- The person is always whoever is signed in, and the follow-up is the same customer's.
create function public.stamp_contact_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.staff_id := coalesce(public.current_staff_id(), new.staff_id);
  if new.follow_up_id is not null and not exists (
    select 1 from public.follow_up_tasks f where f.id = new.follow_up_id and f.customer_id = new.customer_id
  ) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the follow-up is for another customer';
  end if;
  return new;
end;
$$;

create trigger stamp_contact_log before insert on public.contact_logs
  for each row execute function public.stamp_contact_log();
select public.setup_data_table('public.contact_logs');

-- ---------------------------------------------------------------------------
-- Message attempts: each WhatsApp message or call opened, or sent by the API (D-22)
-- ---------------------------------------------------------------------------

create table public.message_attempts (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid references public.reminders (id),
  customer_id uuid not null references public.customers (id),
  phone text not null check (public.is_e164(phone)),
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'sms')),
  kind text not null check (kind in ('message', 'call')),
  -- manual: a staff member pressed the button (wa.me); api: sent by the WhatsApp Cloud API (6.9).
  mode text not null default 'manual' check (mode in ('manual', 'api')),
  staff_id uuid references public.staff (id),
  provider_message_id text check (provider_message_id is null or length(provider_message_id) <= 200),
  status text not null default 'opened' check (status in ('opened', 'sent', 'delivered', 'read', 'failed')),
  error text check (error is null or length(error) <= 500),
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id)
);
create index message_attempts_customer_idx on public.message_attempts (customer_id, at desc);
create index message_attempts_reminder_idx on public.message_attempts (reminder_id) where reminder_id is not null;
-- The monthly count for the cap (D-40).
create index message_attempts_api_month_idx on public.message_attempts (at) where mode = 'api';
create unique index message_attempts_provider_key on public.message_attempts (provider_message_id) where provider_message_id is not null;

create function public.stamp_message_attempt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.mode = 'manual' then
    new.staff_id := coalesce(public.current_staff_id(), new.staff_id);
  end if;
  if new.reminder_id is not null and not exists (
    select 1 from public.reminders r where r.id = new.reminder_id and r.customer_id = new.customer_id
  ) then
    raise exception 'invalid_input' using errcode = 'P0001', detail = 'the reminder is for another customer';
  end if;
  return new;
end;
$$;

create trigger stamp_message_attempt before insert on public.message_attempts
  for each row execute function public.stamp_message_attempt();
select public.setup_data_table('public.message_attempts');

-- ---------------------------------------------------------------------------
-- Confirmation links /r/[token] (D-23): only the hash is kept
-- ---------------------------------------------------------------------------

create table public.confirmation_links (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check (subject_type in ('policy', 'vehicle_license', 'personal_license')),
  subject_id uuid not null,
  customer_id uuid not null references public.customers (id),
  reminder_id uuid references public.reminders (id),
  -- sha256 of the random token, hex. The token itself is only ever in the message.
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  answered text check (answered is null or answered in ('received', 'renew')),
  answered_at timestamptz,
  -- Stopped early: the document was renewed or closed (D-23).
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff (id),
  updated_at timestamptz,
  updated_by uuid references public.staff (id),
  constraint confirmation_links_answer_has_time check ((answered is null) = (answered_at is null))
);
create unique index confirmation_links_token_key on public.confirmation_links (token_hash);
create index confirmation_links_subject_idx on public.confirmation_links (subject_type, subject_id);

create trigger check_subject before insert or update on public.confirmation_links
  for each row execute function public.check_subject();
select public.setup_data_table('public.confirmation_links', array['token_hash']);

-- ---------------------------------------------------------------------------
-- RLS (once per query)
-- ---------------------------------------------------------------------------

create policy reminder_schedules_select on public.reminder_schedules for select to authenticated
  using ((select public.current_staff_id()) is not null);
create policy reminder_schedules_insert on public.reminder_schedules for insert to authenticated
  with check ((select public.has_permission('settings')));
create policy reminder_schedules_update on public.reminder_schedules for update to authenticated
  using ((select public.has_permission('settings'))) with check ((select public.has_permission('settings')));

-- The engine writes reminders; staff read them and mark a manual message (6.3).
create policy reminders_select on public.reminders for select to authenticated
  using ((select public.has_permission('followup')));
create policy reminders_update on public.reminders for update to authenticated
  using ((select public.has_permission('followup'))) with check ((select public.has_permission('followup')));

create policy follow_up_tasks_select on public.follow_up_tasks for select to authenticated
  using ((select public.has_permission('followup')));
create policy follow_up_tasks_update on public.follow_up_tasks for update to authenticated
  using ((select public.has_permission('followup'))) with check ((select public.has_permission('followup')));

create policy contact_logs_select on public.contact_logs for select to authenticated
  using ((select public.has_permission('followup')));
create policy contact_logs_insert on public.contact_logs for insert to authenticated
  with check ((select public.has_permission('followup')));

create policy message_attempts_select on public.message_attempts for select to authenticated
  using ((select public.has_permission('followup')));
create policy message_attempts_insert on public.message_attempts for insert to authenticated
  with check ((select public.has_permission('followup')) and mode = 'manual');

-- Links: staff see that a link exists and its answer, never the hash; only the functions write.
create policy confirmation_links_select on public.confirmation_links for select to authenticated
  using ((select public.has_permission('followup')));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.reminder_schedules, public.reminders, public.follow_up_tasks, public.contact_logs,
  public.message_attempts, public.confirmation_links from anon, authenticated;

grant select on public.reminder_schedules, public.reminders, public.follow_up_tasks, public.contact_logs,
  public.message_attempts to authenticated;
grant select (id, subject_type, subject_id, customer_id, reminder_id, expires_at, answered, answered_at, revoked_at,
              created_at, created_by, updated_at, updated_by)
  on public.confirmation_links to authenticated;

grant insert (name, steps, after_every_days, after_max_days, is_active, sort_order) on public.reminder_schedules to authenticated;
grant update (name, steps, after_every_days, after_max_days, is_active, sort_order, archived_at, archive_reason)
  on public.reminder_schedules to authenticated;

-- A manual message moves a reminder to sent (6.3); the rest is the engine's.
grant update (status, stopped_reason) on public.reminders to authenticated;
grant update (assigned_to, due_on, status, close_reason, close_note, customer_replied_at) on public.follow_up_tasks to authenticated;
grant insert (follow_up_id, customer_id, kind, outcome, next_step, next_on, note) on public.contact_logs to authenticated;
grant insert (reminder_id, customer_id, phone, channel, kind) on public.message_attempts to authenticated;

grant select, insert, update on public.reminder_schedules, public.reminders, public.follow_up_tasks, public.contact_logs,
  public.message_attempts, public.confirmation_links to service_role;

revoke execute on function
  public.check_reminder_steps(),
  public.check_subject(),
  public.guard_follow_up(),
  public.stamp_contact_log(),
  public.stamp_message_attempt()
from public, anon, authenticated, service_role;
revoke execute on function public.subject_customer(text, uuid) from public, anon, authenticated;
grant execute on function public.subject_customer(text, uuid) to service_role;
