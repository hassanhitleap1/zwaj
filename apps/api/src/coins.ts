import { Body, Controller, Get, Post, UseGuards, BadRequestException, ForbiddenException, ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { performLike } from './discovery';
import { findContact, contactError } from './contact-guard';
import { randomUUID } from 'node:crypto';
import { isDuplicate } from './database';

export type CoinAction = 'priority_like' | 'extra_like' | 'boost' | 'reveal_likes_day';

/**
 * Appends one ledger row and moves the cached wallet with it, once per (user, reason, ref).
 * The wallet CHECKs reject an overspend and roll back the ledger row with it.
 */
async function record(tx: any, userId: string, delta: number, purchasedDelta: number, reason: string, ref: string, detail: string, actorId: string | null = null): Promise<boolean> {
  try {
    await tx.execute(sql`insert into coin_ledger(id,user_id,delta,purchased_delta,reason,ref,detail,actor_id)
      values(${randomUUID()},${userId},${delta},${purchasedDelta},${reason},${ref},${detail},${actorId})`);
  } catch (error) {
    if (isDuplicate(error)) return false;
    throw error;
  }
  // Update first: an insert carrying a negative delta would trip the CHECKs before reaching the update.
  await tx.execute(sql`insert into coin_wallets(user_id) values(${userId}) on duplicate key update user_id=user_id`);
  await tx.execute(sql`update coin_wallets set balance=balance+${delta},purchased_balance=purchased_balance+${purchasedDelta},updated_at=now(3) where user_id=${userId}`);
  return true;
}

/** Locks the wallet row and returns total and purchased (card-bought) coins. */
async function lockWallet(tx: any, userId: string) {
  await tx.execute(sql`insert into coin_wallets(user_id) values(${userId}) on duplicate key update user_id=user_id`);
  const [w] = await tx.execute(sql`select balance,purchased_balance from coin_wallets where user_id=${userId} for update`);
  return { balance: Number(w.balance), purchased: Number(w.purchased_balance) };
}
/** Free coins are used before purchased ones, so purchased coins stay available for gifts. */
const purchasedPart = (w: { balance: number; purchased: number }, amount: number) => Math.max(0, amount - (w.balance - w.purchased));

/**
 * Deducts the current cost of an action inside the caller's transaction.
 * requestId makes a retried request a no-op instead of a second charge.
 */
export async function spendCoins(tx: any, userId: string, action: CoinAction, requestId: string): Promise<number> {
  const [cost] = await tx.execute(sql`select cost from coin_costs where action=${action} and active`);
  if (!cost) throw new ForbiddenException('This option is not available right now');
  const amount = Number(cost.cost);
  const wallet = await lockWallet(tx, userId);
  if (wallet.balance < amount)
    throw new HttpException({ message: 'Not enough coins', needed: amount, balance: wallet.balance }, HttpStatus.PAYMENT_REQUIRED);
  if (!await record(tx, userId, -amount, -purchasedPart(wallet, amount), 'spend', requestId, action))
    throw new ConflictException('This request was already processed');
  return amount;
}

/** Gifts can become withdrawable money, so they are paid only with card-bought coins. */
export async function spendPurchasedCoins(tx: any, userId: string, amount: number, ref: string, detail: string) {
  const wallet = await lockWallet(tx, userId);
  if (wallet.purchased < amount)
    throw new HttpException({ message: 'Gifts need purchased coins', needed: amount, purchasedBalance: wallet.purchased }, HttpStatus.PAYMENT_REQUIRED);
  if (!await record(tx, userId, -amount, -amount, 'gift', ref, detail)) throw new ConflictException('This request was already processed');
}

/** Adds (or for admin adjustments, removes) coins once per (reason, ref). Returns false if already applied. */
export async function grantCoins(tx: any, userId: string, amount: number, reason: 'purchase' | 'plan_grant' | 'checkin' | 'admin_adjust' | 'refund', ref: string, detail = '', actorId: string | null = null): Promise<boolean> {
  if (amount === 0) return false;
  let purchasedDelta = reason === 'purchase' && amount > 0 ? amount : 0;
  if (amount < 0) purchasedDelta = -purchasedPart(await lockWallet(tx, userId), -amount);
  return record(tx, userId, amount, purchasedDelta, reason, ref, detail, actorId);
}

const spendRequest = z.object({ requestId: uuid }).strict();

@Controller('coins')
@UseGuards(AuthGuard)
export class CoinsController {
  constructor(private readonly database: Database) {}

  @Get('wallet') async wallet(@UserId() userId: string) {
    const db: any = this.database.db;
    const [wallet] = await db.execute(sql`select balance,purchased_balance from coin_wallets where user_id=${userId}`);
    const history = await db.execute(sql`select id,delta,reason,detail,created_at from coin_ledger where user_id=${userId} order by created_at desc,id desc limit 50`);
    const costs = await db.execute(sql`select action,cost from coin_costs where active order by cost`);
    return { balance: Number(wallet?.balance ?? 0), purchasedBalance: Number(wallet?.purchased_balance ?? 0), history, costs };
  }

  @Get('store') async store(@UserId() userId: string) {
    await this.database.active(userId);
    const db: any = this.database.db;
    const packs = await db.execute(sql`select k.id,k.coins,r.currency,r.amount_minor,r.minor_digits
      from coin_packs k join coin_pack_prices r on r.pack_id=k.id
      join profiles u on u.id=${userId} and u.country=r.country
      where k.active order by k.sort_order,k.coins`);
    const providers = await db.execute(sql`select id,mode,coalesce(json_query(public_config,'$.brands'),'[]') as brands,
      json_contains_path(public_config,'one','$.madaEntityId') as mada from payment_providers where enabled and secret_ciphertext is not null order by id`);
    const [settings] = await db.execute(sql`select mobile_purchases_enabled,(web_return_url is not null) as web_ready from payment_settings`);
    return { packs, providers: settings?.web_ready ? providers : [], mobilePurchasesEnabled: Boolean(settings?.mobile_purchases_enabled) };
  }

  @Post('boost') async boost(@UserId() userId: string, @Body() raw: unknown) {
    const { requestId } = parse(spendRequest, raw);
    await this.database.active(userId);
    return this.database.db.transaction(async (tx: any) => {
      await tx.lock('boost:' + userId);
      const [active] = await tx.execute(sql`select 1 from boosts where user_id=${userId} and ends_at>now(3)`);
      if (active) throw new ConflictException('Boost already active');
      const spent = await spendCoins(tx, userId, 'boost', requestId);
      const id = randomUUID();
      await tx.execute(sql`insert into boosts(id,user_id,ends_at) values(${id},${userId},now(3)+interval 30 minute)`);
      const [boost] = await tx.execute(sql`select id,ends_at from boosts where id=${id}`);
      return { ...boost, coinsSpent: spent };
    });
  }

  @Post('reveal-likes') async revealLikes(@UserId() userId: string, @Body() raw: unknown) {
    const { requestId } = parse(spendRequest, raw);
    await this.database.active(userId);
    return this.database.db.transaction(async (tx: any) => {
      await tx.lock('reveal:' + userId);
      const spent = await spendCoins(tx, userId, 'reveal_likes_day', requestId);
      // Buying again while a reveal is active extends it by another day.
      const id = randomUUID();
      const [last] = await tx.execute(sql`select greatest(now(3),coalesce(max(ends_at),now(3)))+interval 24 hour as ends_at from like_reveals where user_id=${userId}`);
      await tx.execute(sql`insert into like_reveals(id,user_id,ends_at) values(${id},${userId},${new Date(last.ends_at)})`);
      const [reveal] = await tx.execute(sql`select ends_at from like_reveals where id=${id}`);
      return { endsAt: reveal.ends_at, coinsSpent: spent };
    });
  }

  @Post('priority-like') async priorityLike(@UserId() userId: string, @Body() raw: unknown) {
    const p = parse(z.object({ targetId: uuid, requestId: uuid, note: z.string().trim().min(1).max(280).optional() }).strict(), raw);
    const contact = p.note ? findContact(p.note) : null;
    if (contact) throw new BadRequestException(contactError[contact]);
    await this.database.active(userId);
    return this.database.db.transaction((tx: any) => performLike(tx, userId, p.targetId, { mode: 'priority', requestId: p.requestId, note: p.note }));
  }
}
