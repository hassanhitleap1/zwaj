import { Body, Controller, Get, Post, UseGuards, ForbiddenException, ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { performLike } from './discovery';

export type CoinAction = 'priority_like' | 'extra_like' | 'boost' | 'reveal_likes_day';

/**
 * Deducts the current cost of an action inside the caller's transaction.
 * requestId makes a retried request a no-op instead of a second charge.
 */
export async function spendCoins(tx: any, userId: string, action: CoinAction, requestId: string): Promise<number> {
  const [cost] = await tx.execute(sql`select cost from public.coin_costs where action=${action} and active`);
  if (!cost) throw new ForbiddenException('This option is not available right now');
  await tx.execute(sql`insert into public.coin_wallets(user_id) values(${userId}::uuid) on conflict (user_id) do nothing`);
  const [wallet] = await tx.execute(sql`select balance from public.coin_wallets where user_id=${userId}::uuid for update`);
  if (Number(wallet.balance) < Number(cost.cost))
    throw new HttpException({ message: 'Not enough coins', needed: Number(cost.cost), balance: Number(wallet.balance) }, HttpStatus.PAYMENT_REQUIRED);
  const [row] = await tx.execute(sql`insert into public.coin_ledger(user_id,delta,reason,ref,detail)
    values(${userId}::uuid,${-Number(cost.cost)},'spend',${requestId},${action})
    on conflict (user_id,reason,ref) do nothing returning id`);
  if (!row) throw new ConflictException('This request was already processed');
  return Number(cost.cost);
}

/** Adds coins once per (reason, ref). Returns false if that grant was already made. */
export async function grantCoins(tx: any, userId: string, amount: number, reason: 'purchase' | 'plan_grant' | 'checkin' | 'admin_adjust' | 'refund', ref: string, detail = '', actorId: string | null = null): Promise<boolean> {
  if (amount === 0) return false;
  const [row] = await tx.execute(sql`insert into public.coin_ledger(user_id,delta,reason,ref,detail,actor_id)
    values(${userId}::uuid,${amount},${reason},${ref},${detail},${actorId}::uuid)
    on conflict (user_id,reason,ref) do nothing returning id`);
  return Boolean(row);
}

const spendRequest = z.object({ requestId: uuid }).strict();

@Controller('coins')
@UseGuards(AuthGuard)
export class CoinsController {
  constructor(private readonly database: Database) {}

  @Get('wallet') async wallet(@UserId() userId: string) {
    const db: any = this.database.db;
    const [wallet] = await db.execute(sql`select balance from public.coin_wallets where user_id=${userId}::uuid`);
    const history = await db.execute(sql`select id,delta,reason,detail,created_at from public.coin_ledger where user_id=${userId}::uuid order by created_at desc,id desc limit 50`);
    const costs = await db.execute(sql`select action,cost from public.coin_costs where active order by cost`);
    return { balance: Number(wallet?.balance ?? 0), history, costs };
  }

  @Get('store') async store(@UserId() userId: string) {
    await this.database.active(userId);
    const db: any = this.database.db;
    const packs = await db.execute(sql`select k.id,k.coins,r.currency,r.amount_minor,r.minor_digits
      from public.coin_packs k join public.coin_pack_prices r on r.pack_id=k.id
      join public.profiles u on u.id=${userId}::uuid and u.country=r.country
      where k.active order by k.sort_order,k.coins`);
    const providers = await db.execute(sql`select id,mode,coalesce(public_config->'brands','[]'::jsonb) as brands,
      (public_config ? 'madaEntityId') as mada from public.payment_providers where enabled and secret_ciphertext is not null order by id`);
    const [settings] = await db.execute(sql`select mobile_purchases_enabled,(web_return_url is not null) as web_ready from public.payment_settings`);
    return { packs, providers: settings?.web_ready ? providers : [], mobilePurchasesEnabled: Boolean(settings?.mobile_purchases_enabled) };
  }

  @Post('boost') async boost(@UserId() userId: string, @Body() raw: unknown) {
    const { requestId } = parse(spendRequest, raw);
    await this.database.active(userId);
    return this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'boost:' + userId},0))`);
      const [active] = await tx.execute(sql`select 1 from public.boosts where user_id=${userId}::uuid and ends_at>now()`);
      if (active) throw new ConflictException('Boost already active');
      const spent = await spendCoins(tx, userId, 'boost', requestId);
      const [boost] = await tx.execute(sql`insert into public.boosts(user_id,ends_at) values(${userId}::uuid,now()+interval '30 minutes') returning id,ends_at`);
      return { ...boost, coinsSpent: spent };
    });
  }

  @Post('reveal-likes') async revealLikes(@UserId() userId: string, @Body() raw: unknown) {
    const { requestId } = parse(spendRequest, raw);
    await this.database.active(userId);
    return this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'reveal:' + userId},0))`);
      const spent = await spendCoins(tx, userId, 'reveal_likes_day', requestId);
      // Buying again while a reveal is active extends it by another day.
      const [reveal] = await tx.execute(sql`insert into public.like_reveals(user_id,ends_at)
        select ${userId}::uuid, greatest(now(),coalesce(max(ends_at),now()))+interval '24 hours' from public.like_reveals where user_id=${userId}::uuid
        returning ends_at`);
      return { endsAt: reveal.ends_at, coinsSpent: spent };
    });
  }

  @Post('priority-like') async priorityLike(@UserId() userId: string, @Body() raw: unknown) {
    const p = parse(z.object({ targetId: uuid, requestId: uuid, note: z.string().trim().min(1).max(280).optional() }).strict(), raw);
    await this.database.active(userId);
    return this.database.db.transaction((tx: any) => performLike(tx, userId, p.targetId, { mode: 'priority', requestId: p.requestId, note: p.note }));
  }
}
