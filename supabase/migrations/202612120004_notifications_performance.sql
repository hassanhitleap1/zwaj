-- SAKAN device subscriptions, notification preferences and durable delivery outbox.
-- Existing message/like transactional notification inserts are captured automatically.
begin;
create table public.user_devices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 platform text not null check (platform in ('android','ios')),
 push_token text not null unique check (char_length(push_token) between 20 and 4096),
 device_label text check (char_length(device_label)<=80),
 app_version text check (char_length(app_version)<=60),
 enabled boolean not null default true,
 last_seen_at timestamptz not null default now(),
 revoked_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index user_devices_active_user_idx on public.user_devices(user_id) where revoked_at is null and enabled;
create table public.notification_preferences (
 user_id uuid primary key references auth.users(id) on delete cascade,
 messages boolean not null default true,
 matches boolean not null default true,
 likes boolean not null default true,
 verification boolean not null default true,
 subscriptions boolean not null default true,
 marketing boolean not null default false,
 show_private_preview boolean not null default false,
 quiet_hours_start time,
 quiet_hours_end time,
 timezone text not null default 'Asia/Amman' check (char_length(timezone) between 3 and 80),
 updated_at timestamptz not null default now(),
 check ((quiet_hours_start is null) = (quiet_hours_end is null))
);
create table public.notification_outbox (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null unique references public.notifications(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null,
 target_id uuid,
 status text not null default 'pending' check(status in ('pending','processing','delivered','failed','skipped')),
 attempts int not null default 0 check(attempts>=0),
 next_attempt_at timestamptz not null default now(),
 claimed_at timestamptz,
 last_error text check(char_length(last_error)<=500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index notification_outbox_pending_idx on public.notification_outbox(next_attempt_at,id)
 where status='pending';
create index notifications_unread_user_idx on public.notifications(user_id,created_at desc)
 where read_at is null;
create or replace function public.enqueue_notification_outbox()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
 insert into public.notification_outbox(notification_id,user_id,kind,target_id)
 values(new.id,new.user_id,new.kind,new.target_id)
 on conflict(notification_id) do nothing;
 return new;
end;
$$;
create trigger notifications_to_outbox after insert on public.notifications
for each row execute function public.enqueue_notification_outbox();
-- No direct access by client JWT roles. NestJS server uses privileged DB credentials.
do $$
declare t text;
begin
 foreach t in array array['user_devices','notification_preferences','notification_outbox']
 loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;
commit;
