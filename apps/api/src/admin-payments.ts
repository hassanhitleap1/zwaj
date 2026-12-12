import { Body, Controller, Get, Param, Put, Post, UseGuards, BadRequestException, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid, country } from './common';
import { Database } from './database';
import { decryptSecret, encryptSecret, secretHint } from './secrets';
import { grantCoins } from './coins';

const hyperpayEntity = z.string().regex(/^[a-f0-9]{32}$/i, 'HyperPay entity IDs are 32 hex characters');
const publicConfig = {
  stripe: z.object({ publishableKey: z.string().regex(/^pk_(test|live)_[A-Za-z0-9]{10,}$/).optional() }).strict(),
  hyperpay: z.object({
    entityId: hyperpayEntity,
    // mada cards need their own HyperPay entity (Saudi requirement).
    madaEntityId: hyperpayEntity.optional(),
    brands: z.array(z.enum(['VISA', 'MASTER', 'AMEX', 'APPLEPAY'])).min(1).default(['VISA', 'MASTER']),
  }).strict(),
};
const providerUpdate = z.object({
  enabled: z.boolean(),
  mode: z.enum(['test', 'live']),
  publicConfig: z.record(z.unknown()),
  // Write-only. Omit to keep the saved value; send null to remove it.
  secretKey: z.string().trim().min(16).max(400).nullable().optional(),
  webhookSecret: z.string().trim().min(16).max(400).nullable().optional(),
}).strict();
const priceRow = z.object({ country, currency: z.string().regex(/^[A-Z]{3}$/), amountMinor: z.number().int().positive().max(100_000_000), minorDigits: z.number().int().min(0).max(3) }).strict()
  // Stripe and HyperPay both require three-decimal amounts (JOD, KWD, BHD…) to end in 0.
  .refine(p => p.minorDigits !== 3 || p.amountMinor % 10 === 0, 'Three-decimal prices must end in 0');

function checkStripeKeyMode(key: string, mode: 'test' | 'live') {
  const m = /^(sk|rk)_(test|live)_/.exec(key);
  if (!m) throw new BadRequestException('Stripe secret keys start with sk_ or rk_');
  if (m[2] !== mode) throw new BadRequestException(`This is a ${m[2]} key but the mode is ${mode}`);
}

@Controller('admin/payments')
@UseGuards(AuthGuard)
export class AdminPaymentsController {
  constructor(private readonly database: Database) {}

  @Get() async overview(@UserId() userId: string) {
    await this.database.admin(userId);
    const db: any = this.database.db;
    return {
      // Secrets are never returned: only whether one is saved and its last 4 characters.
      providers: await db.execute(sql`select id,enabled,mode,public_config,(secret_ciphertext is not null) as has_secret,secret_hint,
        (webhook_secret_ciphertext is not null) as has_webhook_secret,webhook_secret_hint,updated_at from public.payment_providers order by id`),
      settings: (await db.execute(sql`select mobile_purchases_enabled,web_return_url,updated_at from public.payment_settings`))[0],
      packs: await db.execute(sql`select k.id,k.coins,k.sort_order,k.active,coalesce(json_agg(json_build_object('country',r.country,'currency',r.currency,'amountMinor',r.amount_minor,'minorDigits',r.minor_digits) order by r.country) filter (where r.pack_id is not null),'[]') as prices
        from public.coin_packs k left join public.coin_pack_prices r on r.pack_id=k.id group by k.id order by k.sort_order,k.coins`),
      costs: await db.execute(sql`select action,cost,active from public.coin_costs order by action`),
      planCoins: await db.execute(sql`select id,name_en,monthly_coins from public.plans where id<>'free' order by id`),
      recentPayments: await db.execute(sql`select id,user_id,provider,mode,kind,pack_id,plan_id,coins,amount_minor,currency,minor_digits,status,failure_code,created_at,paid_at
        from public.payments order by created_at desc limit 50`),
      revenue: await db.execute(sql`select provider,mode,currency,minor_digits,count(*)::int as payments,sum(amount_minor)::text as amount_minor
        from public.payments where status='paid' and paid_at>=date_trunc('month',now()) group by provider,mode,currency,minor_digits order by provider,currency`),
    };
  }

  @Put('providers/:id') async saveProvider(@UserId() userId: string, @Param('id') rawId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const id = parse(z.enum(['stripe', 'hyperpay']), rawId);
    const p = parse(providerUpdate, raw);
    const config = parse(publicConfig[id] as z.ZodTypeAny, p.publicConfig);
    if (id === 'stripe' && config.publishableKey && !config.publishableKey.startsWith(`pk_${p.mode}_`)) throw new BadRequestException(`Publishable key does not match ${p.mode} mode`);
    if (id === 'stripe' && p.secretKey) checkStripeKeyMode(p.secretKey, p.mode);
    if (id === 'stripe' && p.webhookSecret && !p.webhookSecret.startsWith('whsec_')) throw new BadRequestException('Stripe webhook secrets start with whsec_');
    return this.database.db.transaction(async (tx: any) => {
      const [current] = await tx.execute(sql`select secret_ciphertext,webhook_secret_ciphertext from public.payment_providers where id=${id} for update`);
      if (!current) throw new NotFoundException('Provider not found');
      let secret = current.secret_ciphertext, hint: string | null | undefined;
      if (p.secretKey === null) { secret = null; hint = null; }
      else if (p.secretKey) { secret = encryptSecret(p.secretKey); hint = secretHint(p.secretKey); }
      let webhook = current.webhook_secret_ciphertext, webhookHint: string | null | undefined;
      if (p.webhookSecret === null) { webhook = null; webhookHint = null; }
      else if (p.webhookSecret) { webhook = encryptSecret(p.webhookSecret); webhookHint = secretHint(p.webhookSecret); }
      if (p.enabled && !secret) throw new BadRequestException('Save a secret key before enabling this provider');
      // Switching mode with an old Stripe key would charge in the wrong environment.
      if (id === 'stripe' && secret && !p.secretKey) checkStripeKeyMode(decryptSecret(secret), p.mode);
      await tx.execute(sql`update public.payment_providers set enabled=${p.enabled},mode=${p.mode},public_config=${JSON.stringify(config)}::jsonb,
        secret_ciphertext=${secret},webhook_secret_ciphertext=${webhook},
        secret_hint=${hint === undefined ? sql`secret_hint` : hint},webhook_secret_hint=${webhookHint === undefined ? sql`webhook_secret_hint` : webhookHint},
        updated_by=${userId}::uuid,updated_at=now() where id=${id}`);
      // The audit entry records what changed, never the secret itself.
      const changes = [p.enabled ? 'enabled' : 'disabled', p.mode, p.secretKey !== undefined ? 'secret' : '', p.webhookSecret !== undefined ? 'webhook' : ''].filter(Boolean).join(',');
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${`payment_provider:${id}:${changes}`})`);
      return { id, enabled: p.enabled, mode: p.mode, hasSecret: Boolean(secret), hasWebhookSecret: Boolean(webhook) };
    });
  }

  @Put('settings') async saveSettings(@UserId() userId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const p = parse(z.object({ mobilePurchasesEnabled: z.boolean(), webReturnUrl: z.string().url().startsWith('https://').nullable() }).strict(), raw);
    await this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`update public.payment_settings set mobile_purchases_enabled=${p.mobilePurchasesEnabled},web_return_url=${p.webReturnUrl},updated_by=${userId}::uuid,updated_at=now()`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${'payment_settings:update'})`);
    });
    return { ok: true };
  }

  @Put('packs/:id') async savePack(@UserId() userId: string, @Param('id') rawId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const id = parse(z.string().regex(/^[a-z0-9_]{2,40}$/), rawId);
    const p = parse(z.object({ coins: z.number().int().min(1).max(100000), sortOrder: z.number().int().min(0).max(100).default(0), active: z.boolean(), prices: z.array(priceRow).max(30) }).strict(), raw);
    if (new Set(p.prices.map(r => r.country)).size !== p.prices.length) throw new BadRequestException('One price per country');
    await this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`insert into public.coin_packs(id,coins,sort_order,active) values(${id},${p.coins},${p.sortOrder},${p.active})
        on conflict(id) do update set coins=excluded.coins,sort_order=excluded.sort_order,active=excluded.active`);
      await tx.execute(sql`delete from public.coin_pack_prices where pack_id=${id}`);
      for (const r of p.prices) await tx.execute(sql`insert into public.coin_pack_prices values(${id},${r.country},${r.currency},${r.amountMinor},${r.minorDigits})`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${'coin_pack:' + id})`);
    });
    return { ok: true };
  }

  @Put('costs/:action') async saveCost(@UserId() userId: string, @Param('action') rawAction: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const action = parse(z.enum(['priority_like', 'extra_like', 'boost', 'reveal_likes_day']), rawAction);
    const p = parse(z.object({ cost: z.number().int().min(1).max(10000), active: z.boolean() }).strict(), raw);
    await this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`update public.coin_costs set cost=${p.cost},active=${p.active} where action=${action}`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${'coin_cost:' + action})`);
    });
    return { ok: true };
  }

  @Put('plan-coins/:planId') async savePlanCoins(@UserId() userId: string, @Param('planId') rawPlan: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const planId = parse(z.enum(['premium', 'gold']), rawPlan);
    const p = parse(z.object({ monthlyCoins: z.number().int().min(0).max(10000) }).strict(), raw);
    await this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`update public.plans set monthly_coins=${p.monthlyCoins} where id=${planId}`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${'plan_coins:' + planId})`);
    });
    return { ok: true };
  }

  /** Support adjustments (goodwill, refunds). Debits cannot take a balance below zero. */
  @Post('coins/adjust') async adjust(@UserId() userId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const p = parse(z.object({ userId: uuid, delta: z.number().int().min(-10000).max(10000).refine(v => v !== 0), detail: z.string().trim().min(3).max(200), requestId: uuid }).strict(), raw);
    return this.database.db.transaction(async (tx: any) => {
      const [profile] = await tx.execute(sql`select id from public.profiles where id=${p.userId}::uuid`);
      if (!profile) throw new NotFoundException('User not found');
      if (p.delta < 0) {
        const [w] = await tx.execute(sql`select balance from public.coin_wallets where user_id=${p.userId}::uuid for update`);
        if (Number(w?.balance ?? 0) + p.delta < 0) throw new BadRequestException('Balance would go below zero');
      }
      const done = await grantCoins(tx, p.userId, p.delta, 'admin_adjust', p.requestId, p.detail, userId);
      if (done) await tx.execute(sql`insert into public.audit_logs(actor_id,action,target_id) values(${userId}::uuid,${'coins:adjust:' + p.delta},${p.userId}::uuid)`);
      return { applied: done };
    });
  }
}
