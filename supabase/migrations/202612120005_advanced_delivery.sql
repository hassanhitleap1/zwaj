-- Advanced delivery tracking for transactional outbox.
begin;
create table public.notification_deliveries (
 id uuid primary key default gen_random_uuid(),
 outbox_id uuid not null references public.notification_outbox(id) on delete cascade,
 device_id uuid not null references public.user_devices(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','invalid','failed')),
 attempts int not null default 0,
 provider_message_id text,
 last_error text,
 updated_at timestamptz not null default now(),
 unique(outbox_id,device_id)
);
create index notification_deliveries_outbox_idx on public.notification_deliveries(outbox_id,status);
create index notification_outbox_stale_idx on public.notification_outbox(claimed_at)
 where status='processing';
alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from public,anon,authenticated;
commit;
