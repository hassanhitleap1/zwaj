-- Coins wallet, coin packs, Stripe/HyperPay payments and admin-managed provider settings.
-- Apply after 202612120001_core.sql. NestJS is the only reader/writer; no client grants.
begin;

-- Packs people can buy, priced per market like plans.
create table public.coin_packs (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  coins integer not null check (coins between 1 and 100000),
  sort_order smallint not null default 0,
  active boolean not null default true
);
create table public.coin_pack_prices (
  pack_id text not null references public.coin_packs(id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor integer not null check (amount_minor > 0),
  minor_digits smallint not null check (minor_digits between 0 and 3),
  primary key (pack_id,country)
);
-- Experimental prices to test, not market facts. Admin can change them.
insert into public.coin_packs(id,coins,sort_order) values ('starter',50,1),('popular',150,2),('value',400,3);
insert into public.coin_pack_prices values
 ('starter','JO','JOD',1990,3),('popular','JO','JOD',4990,3),('value','JO','JOD',11990,3),
 ('starter','SA','SAR',1500,2),('popular','SA','SAR',3900,2),('value','SA','SAR',8900,2),
 ('starter','AE','AED',1500,2),('popular','AE','AED',3900,2),('value','AE','AED',8900,2);

-- What spending coins buys. Admin-editable.
create table public.coin_costs (
  action text primary key check (action in ('priority_like','extra_like','boost','reveal_likes_day')),
  cost integer not null check (cost between 1 and 10000),
  active boolean not null default true
);
insert into public.coin_costs values ('priority_like',10,true),('extra_like',2,true),('boost',25,true),('reveal_likes_day',15,true);

-- Coins included with a membership, granted when the membership starts.
alter table public.plans add column monthly_coins integer not null default 0 check (monthly_coins >= 0);
update public.plans set monthly_coins = case id when 'premium' then 30 when 'gold' then 80 else 0 end;

-- Balance is derived from an append-only ledger; the wallet row is a cached sum kept by trigger.
create table public.coin_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
create table public.coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  delta integer not null check (delta <> 0),
  reason text not null check (reason in ('purchase','spend','plan_grant','checkin','admin_adjust','refund')),
  -- Idempotency key: payment id, subscription id, spend request id or check-in date.
  ref text not null check (char_length(ref) between 1 and 200),
  detail text not null default '' check (char_length(detail) <= 200),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id,reason,ref)
);
create index coin_ledger_user_idx on public.coin_ledger(user_id,created_at desc);
create function public.apply_coin_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.coin_wallets(user_id,balance) values (new.user_id,0) on conflict (user_id) do nothing;
  -- The balance >= 0 check rejects an overspend and rolls back the ledger row with it.
  update public.coin_wallets set balance = balance + new.delta, updated_at = now() where user_id = new.user_id;
  return new;
end $$;
create trigger coin_ledger_apply after insert on public.coin_ledger for each row execute function public.apply_coin_ledger();
create function public.coin_ledger_append_only() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'coin_ledger is append-only'; end $$;
create trigger coin_ledger_no_update before update or delete on public.coin_ledger for each row execute function public.coin_ledger_append_only();

-- Paid "who liked me" for a day, and priority interest with an optional note.
create table public.like_reveals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > created_at)
);
create index like_reveals_user_idx on public.like_reveals(user_id,ends_at desc);
alter table public.likes add column priority boolean not null default false;
alter table public.likes add column note text check (note is null or char_length(note) between 1 and 280);
-- Priority likes are listed first in the receiver's likes.
create index likes_received_priority_idx on public.likes(receiver_id,priority desc,created_at desc);

-- Payment providers. Secrets are AES-256-GCM ciphertext made by the API with PAYMENT_CONFIG_KEY;
-- the database never sees a plaintext key and the admin API never returns one.
create table public.payment_providers (
  id text primary key check (id in ('stripe','hyperpay')),
  enabled boolean not null default false,
  mode text not null default 'test' check (mode in ('test','live')),
  public_config jsonb not null default '{}'::jsonb,
  secret_ciphertext text,
  secret_hint text check (secret_hint is null or char_length(secret_hint) <= 8),
  webhook_secret_ciphertext text,
  webhook_secret_hint text check (webhook_secret_hint is null or char_length(webhook_secret_hint) <= 8),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.payment_providers(id) values ('stripe'),('hyperpay');
create table public.payment_settings (
  id boolean primary key default true check (id),
  -- Apple/Google require their own billing for digital goods sold in-app; keep off unless cleared.
  mobile_purchases_enabled boolean not null default false,
  web_return_url text check (web_return_url is null or web_return_url ~ '^https://'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings(id) values (true);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null references public.payment_providers(id),
  mode text not null check (mode in ('test','live')),
  kind text not null check (kind in ('coins','plan')),
  pack_id text references public.coin_packs(id),
  plan_id text references public.plans(id) check (plan_id is null or plan_id <> 'free'),
  coins integer check (coins is null or coins > 0),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  minor_digits smallint not null check (minor_digits between 0 and 3),
  status text not null default 'pending' check (status in ('pending','paid','failed','expired')),
  provider_ref text,
  -- HyperPay entity used for this checkout (card or mada), needed to query its status.
  provider_account text check (provider_account is null or char_length(provider_account) <= 64),
  failure_code text check (failure_code is null or char_length(failure_code) <= 80),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check ((kind='coins' and pack_id is not null and coins is not null and plan_id is null) or (kind='plan' and plan_id is not null and pack_id is null and coins is null)),
  unique (provider,provider_ref)
);
create index payments_user_idx on public.payments(user_id,created_at desc);
create index payments_status_idx on public.payments(status,created_at desc);

-- Paid plan purchases reuse subscription_requests so entitlements and admin reporting keep working.
alter table public.subscription_requests add column payment_id uuid unique references public.payments(id);

do $$
declare t text;
begin
  foreach t in array array['coin_packs','coin_pack_prices','coin_costs','coin_wallets','coin_ledger','like_reveals','payment_providers','payment_settings','payments']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;
revoke all on function public.apply_coin_ledger() from public;
commit;
