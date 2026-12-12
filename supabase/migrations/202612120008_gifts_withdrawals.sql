-- Chat gifts paid with purchased coins, recipient earnings in JOD, and staff-paid withdrawals
-- to CliQ / Zain Cash / Orange Money. Apply after 202612120006_coins_payments.sql.
begin;

-- 1. Track which coins were bought with money. Gifts (which can become cash) may only use those,
--    so free coins from check-ins, memberships or support can't be turned into withdrawals.
alter table public.coin_ledger add column purchased_delta integer not null default 0;
alter table public.coin_ledger add constraint coin_ledger_purchased_delta_check
  check (purchased_delta between least(delta,0) and greatest(delta,0));
alter table public.coin_wallets add column purchased_balance integer not null default 0;
alter table public.coin_wallets add constraint coin_wallets_purchased_check check (purchased_balance between 0 and balance);
alter table public.coin_ledger drop constraint coin_ledger_reason_check;
alter table public.coin_ledger add constraint coin_ledger_reason_check
  check (reason in ('purchase','spend','plan_grant','checkin','admin_adjust','refund','gift'));

-- One-time backfill of existing purchases (the append-only guard is paused only for this statement).
alter table public.coin_ledger disable trigger coin_ledger_no_update;
update public.coin_ledger set purchased_delta = delta where reason = 'purchase' and delta > 0;
alter table public.coin_ledger enable trigger coin_ledger_no_update;
-- Earlier spends didn't record which coins they used: assume free coins went first, capped at the balance.
update public.coin_wallets w set purchased_balance = least(w.balance, greatest(0, coalesce((
  select sum(purchased_delta) from public.coin_ledger l where l.user_id = w.user_id), 0)));

create or replace function public.apply_coin_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.coin_wallets(user_id,balance) values (new.user_id,0) on conflict (user_id) do nothing;
  -- Checks on coin_wallets reject an overspend and roll back the ledger row with it.
  update public.coin_wallets set balance = balance + new.delta, purchased_balance = purchased_balance + new.purchased_delta,
    updated_at = now() where user_id = new.user_id;
  return new;
end $$;

-- 2. Gift catalogue and rules (admin-editable).
create table public.gift_types (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name_ar text not null check (char_length(name_ar) between 1 and 40),
  name_en text not null check (char_length(name_en) between 1 and 40),
  emoji text not null default '🎁' check (char_length(emoji) between 1 and 8),
  coin_cost integer not null check (coin_cost between 1 and 1000000),
  -- What the gift is worth before the platform fee, in JOD fils (3 decimals).
  value_minor integer not null check (value_minor > 0 and value_minor % 10 = 0),
  sort_order smallint not null default 0,
  active boolean not null default true
);
-- Coin costs are set so that even the cheapest coin pack (value: 400 coins / 11.990 JOD ≈ 0.030 JOD per coin)
-- pays for the gift value. Review whenever pack prices change.
insert into public.gift_types(id,name_ar,name_en,emoji,coin_cost,value_minor,sort_order) values
  ('gift_5','هدية 5 دنانير','5 JOD gift','🌹',170,5000,1),
  ('gift_10','هدية 10 دنانير','10 JOD gift','💐',340,10000,2);

create table public.gift_settings (
  id boolean primary key default true check (id),
  -- Off until the business has confirmed payout licensing, terms and support with its advisers.
  enabled boolean not null default false,
  fee_percent numeric(5,2) not null default 10 check (fee_percent between 0 and 50),
  hold_days integer not null default 7 check (hold_days between 0 and 60),
  min_withdrawal_minor integer not null default 10000 check (min_withdrawal_minor > 0),
  verified_only boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.gift_settings(id) values (true);

create table public.gifts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  gift_type text not null references public.gift_types(id),
  coin_cost integer not null check (coin_cost > 0),
  value_minor integer not null check (value_minor > 0),
  fee_minor integer not null check (fee_minor >= 0),
  net_minor integer not null check (net_minor >= 0 and net_minor + fee_minor = value_minor),
  currency text not null default 'JOD' check (currency ~ '^[A-Z]{3}$'),
  minor_digits smallint not null default 3,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (sender_id,request_id),
  check (sender_id <> receiver_id)
);
create index gifts_receiver_idx on public.gifts(receiver_id,created_at desc);
create index gifts_created_idx on public.gifts(created_at desc);
alter table public.messages add column gift_id uuid unique references public.gifts(id) on delete set null;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like','match','message','verification','subscription','reminder','gift','payout'));

-- 3. Earnings (real money owed to members), append-only like the coin ledger.
create table public.earnings_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_minor integer not null check (amount_minor <> 0),
  currency text not null default 'JOD' check (currency ~ '^[A-Z]{3}$'),
  minor_digits smallint not null default 3,
  reason text not null check (reason in ('gift_received','withdrawal','withdrawal_reversed','admin_adjust')),
  ref uuid not null,
  -- Gifts are held before they can be withdrawn; debits are effective immediately.
  available_at timestamptz not null default now(),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id,reason,ref)
);
create index earnings_ledger_user_idx on public.earnings_ledger(user_id,created_at desc);
create trigger earnings_ledger_no_update before update or delete on public.earnings_ledger
  for each row execute function public.coin_ledger_append_only();

create table public.payout_methods (
  user_id uuid not null references public.profiles(id) on delete cascade,
  method text not null check (method in ('cliq','zaincash','orange_money')),
  -- CliQ alias or mobile number; wallet mobile number for Zain Cash / Orange Money.
  account text not null check (char_length(account) between 3 and 40),
  holder_name text not null check (char_length(holder_name) between 2 and 80),
  updated_at timestamptz not null default now(),
  primary key (user_id,method)
);

create table public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'JOD',
  minor_digits smallint not null default 3,
  method text not null check (method in ('cliq','zaincash','orange_money')),
  -- Copied at request time so a later edit can't redirect a payout already approved.
  account text not null,
  holder_name text not null,
  status text not null default 'pending' check (status in ('pending','paid','rejected','cancelled')),
  payout_reference text unique check (payout_reference is null or char_length(payout_reference) between 4 and 120),
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 300),
  reviewer_id uuid references auth.users(id) on delete set null,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (user_id,request_id)
);
create unique index withdrawals_one_pending_idx on public.withdrawals(user_id) where status='pending';
create index withdrawals_status_idx on public.withdrawals(status,created_at);

do $$
declare t text;
begin
  foreach t in array array['gift_types','gift_settings','gifts','earnings_ledger','payout_methods','withdrawals']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;
commit;
