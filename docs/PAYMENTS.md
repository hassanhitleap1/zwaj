# Coins & payments (Stripe, HyperPay) | العملات والدفع

## What members get
- **Coins wallet**: balance and history (`GET /api/v1/coins/wallet`).
- **Buy coins or a membership** by card through Stripe Checkout or HyperPay (COPYandPAY, including mada with its own entity).
- **Spend coins** (costs are set in admin):

| Action | Default cost | Endpoint |
|---|---:|---|
| Priority interest with an optional note (shown first in the receiver's likes) | 10 | `POST /coins/priority-like {targetId, note?, requestId}` |
| Extra like after the free daily limit | 2 | `POST /discovery/likes {targetId, useCoins:true, requestId}` |
| Boost for 30 minutes | 25 | `POST /coins/boost {requestId}` |
| See who liked you for 24 hours | 15 | `POST /coins/reveal-likes {requestId}` |

- Memberships include coins (Premium 30, Gold 80 by default), granted once when the membership starts, whether it is paid by card or approved by staff.
- Like, match and chat stay free.

`requestId` is a client-generated UUID: retrying the same request never charges twice.

## Guarantees
- **Balance can't go wrong**: every change is a row in an append-only `coin_ledger` (updates/deletes are rejected); `coin_wallets.balance` is maintained by trigger and has a `>= 0` check.
- **Coins are added only after the provider confirms**: a Stripe webhook verified with the signing secret, or a server-side status call to Stripe/HyperPay. The amount, currency and provider reference must match what we created; a mismatch marks the payment `failed (amount_mismatch)` and is written to the audit log.
- **Each payment is fulfilled once**: the payment row is locked; ledger entries are unique per payment.
- **Provider keys**: entered in admin, encrypted with AES-256-GCM using `PAYMENT_CONFIG_KEY`, never returned by any API (admin only sees the last 4 characters). Every change is in the audit log.

## Set up
1. Apply `supabase/migrations/202612120006_coins_payments.sql` (after the earlier migrations).
2. API environment (server only):
   ```
   PAYMENT_CONFIG_KEY=<openssl rand -base64 32>
   PUBLIC_API_URL=https://api.your-domain.com
   ```
   Store `PAYMENT_CONFIG_KEY` in your host's secret manager. If it is lost, re-enter provider keys in admin.
3. Admin dashboard → **Payments & coins**:
   - **General**: set the return URL (the wallet page of the web app, `https://…`). Leave "Allow purchases inside the mobile apps" **off** unless you've confirmed store rules (below).
   - **Stripe**: secret key (`sk_test_…` / `sk_live_…`, must match the mode), webhook signing secret (`whsec_…`). In the Stripe dashboard add the webhook endpoint shown on the page for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`.
   - **HyperPay**: access token, card entity ID, optional mada entity ID, card brands. Test mode uses `eu-test.oppwa.com`, live uses `eu-prod.oppwa.com`.
   - Turn the provider on. Start in **test** mode and run a test card end to end before switching to **live**.
4. Edit coin packs, prices per country, coin costs and membership coins in the same page.

Three-decimal currencies (JOD, KWD, BHD) must end in 0 (e.g. 1.990 JOD): both providers require it, and admin enforces it.

## App Store / Google Play
Apple and Google require their own in-app purchase system for digital goods such as coins and memberships bought inside iOS/Android apps. Stripe and HyperPay are fine on the **web app**. The API refuses mobile checkouts unless the admin switch is on, and the store endpoint tells apps whether to show the buy button. Adding StoreKit / Play Billing validation is a separate piece of work.

## Not included yet
- Refunds through the provider (support can return coins with "Adjust a user's coins"; refund the card in the Stripe/HyperPay dashboard).
- Automatic membership renewal (memberships are 30 days, bought again by the member).
- HyperPay server-to-server webhooks (status is confirmed when the member returns; add the webhook if members often close the page before returning).

## Gifts in chat and withdrawals
- **Gifts** (default 🌹 5 JOD = 170 coins, 💐 10 JOD = 340 coins) can be sent inside a chat between matched members. They appear as a chat message.
- **Only card-bought coins can pay for gifts.** The wallet tracks purchased coins separately, and ordinary spending uses free coins first. Coins from check-ins, memberships or support can never become cash.
- **The platform keeps a 10% fee.** The receiver gets 90% of the gift value in JOD, held for **7 days** before it can be withdrawn.
- **Withdrawals**:
  - the member adds CliQ (alias or mobile), Zain Cash or Orange Money (mobile) in settings, then requests at least **10 JOD**
  - only **verified** accounts can withdraw
  - an open report against the member freezes withdrawals
  - one pending request at a time
  - the payout details are copied at request time, so later edits can't redirect money
- **Staff pay by hand**: Admin → *Gifts & withdrawals* shows the queue with the account, name, verification status, how many people sent the member gifts, and open reports. Staff send the money and enter the transfer reference, or reject the request, which returns the amount.
- **Admin settings**: on/off, fee %, hold days, minimum withdrawal, verified-only, and gift names, values and coin costs. A gift's coin cost can't be set below its value at the cheapest coin pack.
- **Gifts are off by default.** Before turning them on, confirm with your legal and finance advisers that paying members out is allowed under your licences in Jordan (Central Bank of Jordan rules on payments and e-wallets), and update the terms, privacy policy and AML/KYC procedures. Apple and Google don't allow cashing out coins bought through their in-app purchase, so keep mobile coin purchases off or exclude those coins.
