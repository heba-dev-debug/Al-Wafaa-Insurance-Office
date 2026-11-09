-- 6.7 fix: «رسائل انبعتت» counted only reminders marked «انبعتت». A message the customer answered
-- through its confirmation link (confirmed / renewal_requested) was obviously sent too, even if
-- nobody pressed «انبعتت»; the list already showed it as sent, so the number now agrees.

create or replace function public.message_stats(p_days integer default 7)
returns table (sent bigint, ready bigint, answered bigint, renew bigint, escalated bigint)
language sql stable security invoker
set search_path = ''
as $$
  with since as (select public.today_hebron() - greatest(least(p_days, 90), 1) as d),
  r as (select r.* from public.reminders r, since s where r.scheduled_for >= s.d)
  select
    (select count(*) from r
      where r.status in ('confirmed', 'renewal_requested')
         or (r.status in ('sent', 'delivered', 'read', 'no_reply', 'contacted')
             and exists (select 1 from public.message_attempts a where a.reminder_id = r.id and a.status in ('sent', 'delivered', 'read')))),
    (select count(*) from r where r.status in ('ready', 'scheduled') and r.scheduled_for <= public.today_hebron()),
    (select count(distinct (f.subject_type, f.subject_id)) from public.follow_up_tasks f, since s
       where f.customer_replied_at >= s.d),
    (select count(*) from public.confirmation_links l, since s where l.answered = 'renew' and l.answered_at >= s.d),
    (select count(*) from public.follow_up_tasks f where f.status = 'escalated')
$$;
