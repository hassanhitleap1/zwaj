import { Body, Controller, Get, Header, Param, Post, Req, UseGuards, BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { PaymentGateway, Verified, stripeVerified, verifyStripeSignature } from './payment-gateway';
import { decryptSecret } from './secrets';
import { entitlementQuery } from './subscriptions';
import { grantCoins } from './coins';

const checkoutSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('coins'), packId: z.string().regex(/^[a-z0-9_]{2,40}$/), provider: z.enum(['stripe', 'hyperpay']), method: z.enum(['card', 'mada']).default('card'), platform: z.enum(['web', 'android', 'ios']) }).strict(),
  z.object({ kind: z.literal('plan'), planId: z.enum(['premium', 'gold']), provider: z.enum(['stripe', 'hyperpay']), method: z.enum(['card', 'mada']).default('card'), platform: z.enum(['web', 'android', 'ios']) }).strict(),
]);

async function providerConfig(db: any, id: string) {
  const [p] = await db.execute(sql`select id,enabled,mode,public_config,secret_ciphertext,webhook_secret_ciphertext from public.payment_providers where id=${id}`);
  return p;
}
const html = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/**
 * Marks a payment paid and delivers what was bought, exactly once. The amount, currency and
 * provider reference must match what the provider itself reported, never what the client says.
 */
export async function fulfilPayment(tx: any, paymentId: string, providerRef: string, verified: Verified) {
  const [p] = await tx.execute(sql`select * from public.payments where id=${paymentId}::uuid for update`);
  if (!p) throw new NotFoundException('Payment not found');
  if (p.status === 'paid') return { status: 'paid' };
  if (p.provider_ref !== providerRef) throw new ConflictException('Provider reference mismatch');
  if (!verified.paid) {
    if (verified.pending || p.status !== 'pending') return { status: p.status };
    await tx.execute(sql`update public.payments set status='failed',failure_code=${verified.code} where id=${paymentId}::uuid`);
    return { status: 'failed' };
  }
  if (verified.amountMinor !== Number(p.amount_minor) || verified.currency !== p.currency) {
    await tx.execute(sql`update public.payments set status='failed',failure_code='amount_mismatch' where id=${paymentId}::uuid`);
    await tx.execute(sql`insert into public.audit_logs(action,target_id) values('payment:amount_mismatch',${paymentId}::uuid)`);
    return { status: 'failed' };
  }
  await tx.execute(sql`update public.payments set status='paid',paid_at=now(),failure_code=null where id=${paymentId}::uuid`);
  if (p.kind === 'coins') {
    await grantCoins(tx, p.user_id, Number(p.coins), 'purchase', p.id, p.pack_id);
  } else {
    // Same records as a staff-approved request, so entitlements and admin reports work unchanged.
    const [request] = await tx.execute(sql`insert into public.subscription_requests(user_id,plan_id,amount_minor,currency,minor_digits,status,payment_reference,resolved_at,payment_id)
      values(${p.user_id}::uuid,${p.plan_id},${p.amount_minor},${p.currency},${p.minor_digits},'approved',${p.provider + ':' + providerRef},now(),${p.id}::uuid) returning id`);
    await tx.execute(sql`update public.subscriptions set revoked_at=now() where user_id=${p.user_id}::uuid and revoked_at is null and ends_at>now()`);
    const [sub] = await tx.execute(sql`insert into public.subscriptions(user_id,plan_id,request_id,ends_at) values(${p.user_id}::uuid,${p.plan_id},${request.id}::uuid,now()+interval '30 days') returning id`);
    const [plan] = await tx.execute(sql`select monthly_coins from public.plans where id=${p.plan_id}`);
    await grantCoins(tx, p.user_id, Number(plan.monthly_coins), 'plan_grant', sub.id, p.plan_id);
  }
  await tx.execute(sql`insert into public.notifications(user_id,kind,target_id) values(${p.user_id}::uuid,'subscription',${p.id}::uuid)`);
  return { status: 'paid' };
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly database: Database, private readonly gateway: PaymentGateway) {}

  @Post('checkout') @UseGuards(AuthGuard)
  async checkout(@UserId() userId: string, @Body() raw: unknown) {
    const c = parse(checkoutSchema, raw);
    await this.database.active(userId);
    const db: any = this.database.db;
    const [settings] = await db.execute(sql`select mobile_purchases_enabled,web_return_url from public.payment_settings`);
    if (c.platform !== 'web' && !settings?.mobile_purchases_enabled) throw new ForbiddenException('Purchases are available on the web version');
    if (!settings?.web_return_url) throw new ServiceUnavailableException('Payments are not configured yet');
    const provider = await providerConfig(db, c.provider);
    if (!provider?.enabled || !provider.secret_ciphertext) throw new ServiceUnavailableException('This payment method is not available');
    const entityId = c.provider === 'hyperpay' ? (c.method === 'mada' ? provider.public_config?.madaEntityId : provider.public_config?.entityId) : null;
    if (c.provider === 'hyperpay' && !entityId) throw new BadRequestException('This card type is not available');

    const payment = await db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'billing:' + userId},0))`);
      if (c.kind === 'plan') {
        const [ent] = await tx.execute(entitlementQuery(userId));
        if (ent.plan_id !== 'free') throw new ConflictException('Your current membership is still active');
        const [price] = await tx.execute(sql`select r.amount_minor,r.currency,r.minor_digits,p.name_en from public.plan_prices r join public.plans p on p.id=r.plan_id
          join public.profiles u on u.country=r.country where u.id=${userId}::uuid and r.plan_id=${c.planId} and p.active`);
        if (!price) throw new NotFoundException('Plan unavailable in your country');
        const [row] = await tx.execute(sql`insert into public.payments(user_id,provider,mode,kind,plan_id,amount_minor,currency,minor_digits)
          values(${userId}::uuid,${c.provider},${provider.mode},'plan',${c.planId},${price.amount_minor},${price.currency},${price.minor_digits}) returning *`);
        return { ...row, description: `Zwaj ${price.name_en} — 30 days` };
      }
      const [pack] = await tx.execute(sql`select k.coins,r.amount_minor,r.currency,r.minor_digits from public.coin_packs k join public.coin_pack_prices r on r.pack_id=k.id
        join public.profiles u on u.country=r.country where u.id=${userId}::uuid and k.id=${c.packId} and k.active`);
      if (!pack) throw new NotFoundException('Pack unavailable in your country');
      const [row] = await tx.execute(sql`insert into public.payments(user_id,provider,mode,kind,pack_id,coins,amount_minor,currency,minor_digits)
        values(${userId}::uuid,${c.provider},${provider.mode},'coins',${c.packId},${pack.coins},${pack.amount_minor},${pack.currency},${pack.minor_digits}) returning *`);
      return { ...row, description: `Zwaj ${pack.coins} coins` };
    });

    const back = new URL(settings.web_return_url);
    back.searchParams.set('payment', payment.id);
    try {
      const secret = decryptSecret(provider.secret_ciphertext);
      if (c.provider === 'stripe') {
        const cancel = new URL(back); cancel.searchParams.set('cancelled', '1');
        const s = await this.gateway.stripeCreateSession(secret, payment, back.toString(), cancel.toString());
        await db.execute(sql`update public.payments set provider_ref=${s.ref} where id=${payment.id}::uuid`);
        return { paymentId: payment.id, provider: 'stripe', redirectUrl: s.redirectUrl };
      }
      const h = await this.gateway.hyperpayCreateCheckout(secret, entityId, provider.mode, payment);
      await db.execute(sql`update public.payments set provider_ref=${h.ref},provider_account=${entityId} where id=${payment.id}::uuid`);
      const api = (process.env.PUBLIC_API_URL ?? '').replace(/\/$/, '');
      if (!/^https?:\/\//.test(api)) throw new ServiceUnavailableException('PUBLIC_API_URL is not configured');
      return { paymentId: payment.id, provider: 'hyperpay', redirectUrl: `${api}/api/v1/payments/${payment.id}/hyperpay` };
    } catch (error) {
      await db.execute(sql`update public.payments set status='failed',failure_code='checkout_error' where id=${payment.id}::uuid and status='pending'`);
      throw error;
    }
  }

  /** The app calls this after the provider sends the person back; it confirms with the provider if still pending. */
  @Get(':id') @UseGuards(AuthGuard)
  async status(@UserId() userId: string, @Param('id') rawId: string) {
    const id = parse(uuid, rawId);
    const db: any = this.database.db;
    const [p] = await db.execute(sql`select id,provider,provider_ref,provider_account,mode,kind,coins,plan_id,amount_minor,currency,minor_digits,status,created_at,paid_at
      from public.payments where id=${id}::uuid and user_id=${userId}::uuid`);
    if (!p) throw new NotFoundException('Payment not found');
    if (p.status === 'pending' && p.provider_ref) {
      const provider = await providerConfig(db, p.provider);
      if (provider?.secret_ciphertext) {
        const secret = decryptSecret(provider.secret_ciphertext);
        const verified = p.provider === 'stripe'
          ? await this.gateway.stripeStatus(secret, p.provider_ref)
          : await this.gateway.hyperpayStatus(secret, p.provider_account, p.mode, p.provider_ref, Number(p.minor_digits));
        const result = await db.transaction((tx: any) => fulfilPayment(tx, p.id, p.provider_ref, verified));
        p.status = result.status;
      }
    }
    const { provider_ref: _r, provider_account: _a, mode: _m, ...visible } = p;
    return visible;
  }

  /** Hosted HyperPay COPYandPAY page, so web and mobile can open the same checkout URL. */
  @Get(':id/hyperpay') @Header('Content-Type', 'text/html; charset=utf-8') @Header('Cache-Control', 'no-store')
  async hyperpayPage(@Param('id') rawId: string) {
    const id = parse(uuid, rawId);
    const db: any = this.database.db;
    const [p] = await db.execute(sql`select p.id,p.provider_ref,p.provider_account,p.mode,p.currency,p.amount_minor,p.minor_digits from public.payments p
      where p.id=${id}::uuid and p.provider='hyperpay' and p.status='pending' and p.provider_ref is not null and p.created_at>now()-interval '30 minutes'`);
    const [settings] = await db.execute(sql`select web_return_url from public.payment_settings`);
    const provider = await providerConfig(db, 'hyperpay');
    if (!p || !settings?.web_return_url) throw new NotFoundException('Checkout expired');
    const mada = p.provider_account === provider?.public_config?.madaEntityId;
    const brands = mada ? ['MADA'] : (provider?.public_config?.brands ?? ['VISA', 'MASTER']);
    const back = new URL(settings.web_return_url); back.searchParams.set('payment', p.id);
    const base = p.mode === 'live' ? 'https://eu-prod.oppwa.com' : 'https://eu-test.oppwa.com';
    const amount = (Number(p.amount_minor) / 10 ** Number(p.minor_digits)).toFixed(Number(p.minor_digits));
    return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self' ${base} https://*.oppwa.com; script-src 'unsafe-inline' ${base} https://*.oppwa.com; style-src 'unsafe-inline' ${base} https://*.oppwa.com; img-src * data:; frame-src *; connect-src *">
<title>الدفع · Payment</title><style>body{font-family:system-ui,sans-serif;max-width:480px;margin:24px auto;padding:0 16px;color:#173d34}h1{font-size:20px}</style>
<script>var wpwlOptions={locale:"ar",style:"card"};</script><script src="${html(base)}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(p.provider_ref)}"></script></head>
<body><h1>إتمام الدفع · Complete payment</h1><p>${html(amount)} ${html(p.currency)}</p>
<form action="${html(back.toString())}" class="paymentWidgets" data-brands="${html(brands.join(' '))}"></form></body></html>`;
  }

  /** Stripe webhook: verified with the webhook signing secret saved in admin settings. */
  @Post('webhooks/stripe')
  async stripeWebhook(@Req() req: FastifyRequest & { rawBody?: Buffer }) {
    const provider = await providerConfig(this.database.db, 'stripe');
    if (!provider?.webhook_secret_ciphertext || !req.rawBody) throw new ServiceUnavailableException('Stripe webhook not configured');
    const ok = verifyStripeSignature(req.rawBody, req.headers['stripe-signature'] as string | undefined, decryptSecret(provider.webhook_secret_ciphertext));
    if (!ok) throw new UnauthorizedException('Invalid signature');
    const event = JSON.parse(req.rawBody.toString('utf8'));
    if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired'].includes(event?.type)) return { received: true };
    const session = event.data?.object ?? {};
    const paymentId = session.metadata?.payment_id ?? session.client_reference_id;
    if (!uuid.safeParse(paymentId).success || typeof session.id !== 'string') return { received: true };
    const verified = stripeVerified(session);
    if (event.type === 'checkout.session.expired') { verified.pending = false; verified.code = 'expired'; }
    await this.database.db.transaction((tx: any) => fulfilPayment(tx, paymentId, session.id, verified)).catch((e: unknown) => {
      if (!(e instanceof NotFoundException) && !(e instanceof ConflictException)) throw e;
    });
    return { received: true };
  }
}
