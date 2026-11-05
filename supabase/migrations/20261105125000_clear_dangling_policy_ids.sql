-- Before 1.5 adds the foreign keys to policies: a policy_id written before the policies table
-- existed can point at nothing (on the server, one test receivable «فحص الربط» pointed at
-- 00000000-0000-0000-0000-000000000001). Such a link means nothing, so it's cleared; the rows
-- stay, and the change lands in audit_log like any other (D-17). Amounts are untouched.

select set_config('app.reason', 'policy_id pointed at no policy, cleared before the policies foreign keys (1.5)', true);

do $$
begin
  if to_regclass('public.policies') is null then
    update public.receivables set policy_id = null where policy_id is not null;
    update public.paper_refs set policy_id = null where policy_id is not null;
    update public.documents set policy_id = null where policy_id is not null;
  else
    update public.receivables r set policy_id = null
      where r.policy_id is not null and not exists (select 1 from public.policies p where p.id = r.policy_id);
    update public.paper_refs r set policy_id = null
      where r.policy_id is not null and not exists (select 1 from public.policies p where p.id = r.policy_id);
    update public.documents d set policy_id = null
      where d.policy_id is not null and not exists (select 1 from public.policies p where p.id = d.policy_id);
  end if;
end;
$$;

select set_config('app.reason', '', true);
