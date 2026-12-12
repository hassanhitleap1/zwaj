-- Zwaj MVP. Run against a Supabase project, not a public anonymous database.
begin;
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 60),
  birth_date date not null check (birth_date <= current_date - interval '18 years' and birth_date >= current_date - interval '100 years'),
  gender text not null check (gender in ('male','female')),
  country text not null check (country ~ '^[A-Z]{2}$'),
  city text not null check (char_length(city) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 1000),
  marital_status text not null default 'single' check (marital_status in ('single','divorced','widowed','other')),
  goals text not null default '' check (char_length(goals) <= 500),
  interests text[] not null default '{}',
  visible boolean not null default true,
  verified_at timestamptz,
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_discovery_idx on public.profiles (gender,country,birth_date) where visible and suspended_at is null;
create table public.preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  min_age integer not null default 18 check (min_age between 18 and 100),
  max_age integer not null default 65 check (max_age between 18 and 100),
  countries text[] not null default '{}',
  check (min_age <= max_age)
);
create table public.likes (
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (sender_id,receiver_id),
  check (sender_id <> receiver_id)
);
create index likes_received_idx on public.likes(receiver_id,created_at desc);
create index likes_quota_idx on public.likes(sender_id,created_at);
create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id,blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_reverse_idx on public.blocks(blocked_id,blocker_id);
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  member_a uuid not null references public.profiles(id) on delete cascade,
  member_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(member_a,member_b), check (member_a < member_b)
);
create index conversations_a_idx on public.conversations(member_a);
create index conversations_b_idx on public.conversations(member_b);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  client_message_id uuid not null,
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now(),
  unique(sender_id,client_message_id)
);
create index messages_history_idx on public.messages(conversation_id,created_at desc,id desc);
create table public.message_receipts (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(conversation_id,user_id)
);
create table public.plans (
  id text primary key, name_ar text not null, name_en text not null,
  daily_likes integer not null check(daily_likes > 0),
  reveal_likes boolean not null default false,
  monthly_boosts integer not null default 0 check(monthly_boosts >= 0),
  active boolean not null default true
);
create table public.plan_prices (
  plan_id text not null references public.plans(id),
  country text not null check(country ~ '^[A-Z]{2}$'),
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  amount_minor integer not null check(amount_minor >= 0),
  minor_digits smallint not null check(minor_digits between 0 and 3),
  primary key(plan_id,country)
);
insert into public.plans values
 ('free','مجاني','Free',10,false,0,true),
 ('premium','بريميوم','Premium',50,true,1,true),
 ('gold','ذهبي','Gold',100,true,4,true);
-- Initial experimental pricing, no automatic charge or renewal.
insert into public.plan_prices values
 ('free','JO','JOD',0,3),('premium','JO','JOD',4990,3),('gold','JO','JOD',9990,3),
 ('free','SA','SAR',0,2),('premium','SA','SAR',2900,2),('gold','SA','SAR',5900,2),
 ('free','AE','AED',0,2),('premium','AE','AED',2900,2),('gold','AE','AED',5900,2);
create table public.subscription_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text not null references public.plans(id) check(plan_id <> 'free'),
  amount_minor integer not null check(amount_minor > 0),
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  minor_digits smallint not null check(minor_digits between 0 and 3),
  status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
  payment_reference text unique,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index subscription_single_pending_idx on public.subscription_requests(user_id) where status='pending';
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text not null references public.plans(id) check(plan_id <> 'free'),
  request_id uuid not null unique references public.subscription_requests(id) on delete cascade,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  revoked_at timestamptz,
  check (ends_at > starts_at)
);
create index subscriptions_current_idx on public.subscriptions(user_id,ends_at desc) where revoked_at is null;
create table public.boosts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(), ends_at timestamptz not null,
  check(ends_at > created_at)
);
create index boosts_user_idx on public.boosts(user_id,ends_at);
create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(), reviewed_at timestamptz,
  reviewer_id uuid references auth.users(id) on delete set null
);
create unique index verification_pending_idx on public.verification_requests(user_id) where status='pending';
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check(reason in ('harassment','fake_profile','spam','underage','other')),
  details text not null default '' check(char_length(details)<=1000),
  status text not null default 'open' check(status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now(),
  check(reporter_id<>subject_id)
);
create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references auth.users(id) on delete set null,
  action text not null, target_id uuid, created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check(kind in ('like','match','message','verification','subscription')),
  target_id uuid, created_at timestamptz not null default now(), read_at timestamptz
);
create index notifications_user_idx on public.notifications(user_id,created_at desc);
-- Direct client access is deliberately limited. NestJS is the only writer.
do $$
declare t text;
begin
  foreach t in array array['profiles','preferences','likes','blocks','conversations','messages','message_receipts','plans','plan_prices','subscription_requests','subscriptions','boosts','verification_requests','reports','admins','audit_logs','notifications']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;
-- The SELECT-only Realtime rule checks live membership, blocks and account status.
create function public.can_read_conversation(cid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from public.conversations c
   join public.profiles a on a.id=c.member_a
   join public.profiles b on b.id=c.member_b
   where c.id=cid and auth.uid() in (c.member_a,c.member_b)
     and a.suspended_at is null and b.suspended_at is null and a.visible and b.visible
     and not exists(select 1 from public.blocks x where
       (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or
       (x.blocker_id=c.member_b and x.blocked_id=c.member_a))
 )
$$;
revoke all on function public.can_read_conversation(uuid) from public;
grant execute on function public.can_read_conversation(uuid) to authenticated;
grant select on public.messages to authenticated;
create policy messages_member_read on public.messages for select to authenticated using (public.can_read_conversation(conversation_id));
do $$
begin
  if not exists (select 1 from pg_publication where pubname='supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
commit;
