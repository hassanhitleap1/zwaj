-- Daily habits: daily picks, daily check-in coins with streaks, and honest reminders.
-- Apply after 202612120004 (notifications) and 202612120006 (coins).
begin;

create table public.engagement_settings (
  id boolean primary key default true check (id),
  checkin_coins integer not null default 2 check (checkin_coins between 0 and 100),
  streak_bonus_every integer not null default 7 check (streak_bonus_every between 2 and 60),
  streak_bonus_coins integer not null default 5 check (streak_bonus_coins between 0 and 1000),
  daily_picks integer not null default 5 check (daily_picks between 1 and 20),
  reminders_enabled boolean not null default true,
  reminder_after_hours integer not null default 24 check (reminder_after_hours between 2 and 168),
  max_reminders_per_day integer not null default 2 check (max_reminders_per_day between 0 and 5),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.engagement_settings(id) values (true);

-- One row per member per local day; streak counts consecutive days.
create table public.daily_checkins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  streak integer not null check (streak >= 1),
  coins integer not null check (coins >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id,day)
);
create index daily_checkins_day_idx on public.daily_checkins(day);

-- Picks are chosen once per local day so they stay the same all day.
create table public.daily_picks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  picks uuid[] not null,
  created_at timestamptz not null default now(),
  primary key (user_id,day)
);

-- Members can turn reminders off on their own.
alter table public.notification_preferences add column reminders boolean not null default true;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like','match','message','verification','subscription','reminder'));

-- One reminder per (member, reason, key): a match with no first message, or a specific unanswered message.
create table public.reminder_log (
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('no_first_message','reply_waiting')),
  key uuid not null,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (user_id,reason,key)
);
create index reminder_log_user_sent_idx on public.reminder_log(user_id,sent_at desc);

-- Queues reminders about real waiting conversations only. Run periodically by the notification worker.
-- Respects the admin switch, member opt-out, blocks, suspensions and a per-day cap.
create function public.enqueue_engagement_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.engagement_settings; inserted integer := 0;
begin
  select * into s from public.engagement_settings where id;
  if not s.reminders_enabled or s.max_reminders_per_day = 0 then return 0; end if;
  with candidates as (
    -- A mutual match nobody has written to yet: remind both members.
    select m.member as user_id, 'no_first_message'::text as reason, c.id as key, c.id as conversation_id, c.created_at as since
    from public.conversations c
    cross join lateral (values (c.member_a),(c.member_b)) m(member)
    where c.created_at < now() - make_interval(hours => s.reminder_after_hours)
      and c.created_at > now() - interval '14 days'
      and not exists (select 1 from public.messages x where x.conversation_id = c.id)
    union all
    -- The latest message came from the other person and has waited for a reply.
    select case when c.member_a = l.sender_id then c.member_b else c.member_a end, 'reply_waiting', l.id, c.id, l.created_at
    from public.conversations c
    cross join lateral (select x.id, x.sender_id, x.created_at from public.messages x where x.conversation_id = c.id
                        order by x.created_at desc, x.id desc limit 1) l
    where l.created_at < now() - make_interval(hours => s.reminder_after_hours)
      and l.created_at > now() - interval '14 days'
  ), eligible as (
    select distinct on (k.user_id, k.reason, k.key) k.*
    from candidates k
    join public.conversations c on c.id = k.conversation_id
    join public.profiles a on a.id = c.member_a
    join public.profiles b on b.id = c.member_b
    left join public.notification_preferences np on np.user_id = k.user_id
    where a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
      and coalesce(np.reminders, true)
      and not exists (select 1 from public.blocks x where (x.blocker_id = c.member_a and x.blocked_id = c.member_b) or (x.blocker_id = c.member_b and x.blocked_id = c.member_a))
      and not exists (select 1 from public.reminder_log r where r.user_id = k.user_id and r.reason = k.reason and r.key = k.key)
  ), capped as (
    select e.*, row_number() over (partition by e.user_id order by e.since) as n,
      (select count(*) from public.reminder_log r where r.user_id = e.user_id and r.sent_at > now() - interval '24 hours') as sent_today
    from eligible e
  ), logged as (
    insert into public.reminder_log(user_id, reason, key, conversation_id)
    select user_id, reason, key, conversation_id from capped where n + sent_today <= s.max_reminders_per_day
    on conflict do nothing
    returning user_id, conversation_id
  )
  insert into public.notifications(user_id, kind, target_id) select user_id, 'reminder', conversation_id from logged;
  get diagnostics inserted = row_count;
  return inserted;
end $$;
revoke all on function public.enqueue_engagement_reminders() from public;

do $$
declare t text;
begin
  foreach t in array array['engagement_settings','daily_checkins','daily_picks','reminder_log']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;
commit;
