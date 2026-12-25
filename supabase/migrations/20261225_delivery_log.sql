-- Did picks actually reach people's phones? One row per member, per day, per outcome. No device or location details.
create table public.delivery_log (
  day date not null default ((now() at time zone 'America/New_York')::date),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('ok','backup','nolines')),
  last_at timestamptz not null default now(),
  primary key (day, user_id, status)
);
alter table public.delivery_log enable row level security; -- no policies: only the two functions below touch it
revoke all on public.delivery_log from anon, authenticated;

-- A signed-in member's page reports its own outcome.
create function public.report_delivery(p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_status is null or p_status not in ('ok','backup','nolines') then return; end if;
  insert into public.delivery_log(user_id, status) values (auth.uid(), p_status)
  on conflict (day, user_id, status) do update set last_at = now();
  delete from public.delivery_log where user_id = auth.uid() and last_at < now() - interval '30 days';
end $$;
revoke all on function public.report_delivery(text) from public, anon;
grant execute on function public.report_delivery(text) to authenticated;

-- Counts only (no names, emails or ids), for Watchdog. "nolines" leaves out people whose picks loaded afterwards.
create function public.delivery_stats() returns json
language sql stable security definer set search_path = '' as $$
  with r as (select user_id, status, max(last_at) at from public.delivery_log where last_at > now() - interval '24 hours' group by 1, 2),
  latest as (select distinct on (user_id) user_id, status from r order by user_id, at desc)
  select json_build_object(
    'members', (select count(distinct user_id) from r),
    'backup', (select count(distinct user_id) from r where status = 'backup'),
    'nolines', (select count(*) from latest where status = 'nolines'),
    'recovered', (select count(*) from r join latest l using (user_id) where r.status = 'nolines' and l.status <> 'nolines'))
$$;
revoke all on function public.delivery_stats() from public;
grant execute on function public.delivery_stats() to anon, authenticated;
