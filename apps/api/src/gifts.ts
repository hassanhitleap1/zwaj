import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards, BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { spendPurchasedCoins } from './coins';
import { accessible } from './chat';
import { pairLock } from './logic';

const METHODS = ['cliq', 'zaincash', 'orange_money'] as const;
type Method = typeof METHODS[number];
/** Jordanian mobile in any common form → 9627XXXXXXXX. */
export function normalizeJordanMobile(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, '').replace(/^\+/, '').replace(/^00/, '');
  const m = /^(?:962|0)?(7[789]\d{7})$/.exec(digits);
  return m ? '962' + m[1] : null;
}
/** CliQ accepts an alias (up to 10 letters/digits) or a mobile number; wallets need a mobile number. */
export function normalizePayoutAccount(method: Method, raw: string): string {
  const value = raw.trim();
  const mobile = normalizeJordanMobile(value);
  if (mobile) return mobile;
  if (method === 'cliq' && /^[A-Za-z][A-Za-z0-9]{0,9}$/.test(value)) return value.toUpperCase();
  throw new BadRequestException(method === 'cliq' ? 'Enter your CliQ alias or Jordanian mobile number' : 'Enter the Jordanian mobile number of your wallet');
}
/** Fee in fils, rounded to 10 fils (JOD amounts must end in 0). */
export const giftFee = (valueMinor: number, feePercent: number) => Math.round((valueMinor * feePercent) / 100 / 10) * 10;

async function giftSettings(db: any) { return (await db.execute(sql`select * from public.gift_settings`))[0]; }
const balances = (userId: string) => sql`select
  coalesce(sum(amount_minor) filter (where available_at<=now()),0)::int as available_minor,
  coalesce(sum(amount_minor) filter (where available_at>now()),0)::int as held_minor,
  min(available_at) filter (where available_at>now()) as next_release_at
  from public.earnings_ledger where user_id=${userId}::uuid`;

@Controller('gifts')
@UseGuards(AuthGuard)
export class GiftsController {
  constructor(private readonly database: Database) {}

  @Get('catalog') async catalog(@UserId() userId: string) {
    const db: any = this.database.db;
    const s = await giftSettings(db);
    const types = await db.execute(sql`select id,name_ar,name_en,emoji,coin_cost,value_minor from public.gift_types where active order by sort_order,value_minor`);
    const [w] = await db.execute(sql`select purchased_balance from public.coin_wallets where user_id=${userId}::uuid`);
    return { enabled: Boolean(s.enabled), currency: 'JOD', minorDigits: 3, feePercent: Number(s.fee_percent), gifts: s.enabled ? types : [], purchasedBalance: Number(w?.purchased_balance ?? 0) };
  }

  @Post('send') async send(@UserId() userId: string, @Body() raw: unknown) {
    const p = parse(z.object({ conversationId: uuid, giftType: z.string().regex(/^[a-z0-9_]{2,40}$/), requestId: uuid }).strict(), raw);
    await this.database.active(userId);
    return this.database.db.transaction(async (tx: any) => {
      const s = await giftSettings(tx);
      if (!s.enabled) throw new ForbiddenException('Gifts are not available');
      const [conversation] = await tx.execute(sql`select c.member_a,c.member_b ${accessible(userId, p.conversationId)}`);
      if (!conversation) throw new NotFoundException('Conversation unavailable');
      const receiver = String(conversation.member_a === userId ? conversation.member_b : conversation.member_a);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${pairLock(userId, receiver)},0))`);
      const [already] = await tx.execute(sql`select g.*,m.id as message_id from public.gifts g left join public.messages m on m.gift_id=g.id where g.sender_id=${userId}::uuid and g.request_id=${p.requestId}::uuid`);
      if (already) return { gift: already, messageId: already.message_id, replayed: true };
      const [type] = await tx.execute(sql`select * from public.gift_types where id=${p.giftType} and active`);
      if (!type) throw new NotFoundException('Gift unavailable');
      const value = Number(type.value_minor), fee = giftFee(value, Number(s.fee_percent));
      await spendPurchasedCoins(tx, userId, Number(type.coin_cost), p.requestId, 'gift:' + type.id);
      const [gift] = await tx.execute(sql`insert into public.gifts(sender_id,receiver_id,conversation_id,gift_type,coin_cost,value_minor,fee_minor,net_minor,request_id)
        values(${userId}::uuid,${receiver}::uuid,${p.conversationId}::uuid,${type.id},${type.coin_cost},${value},${fee},${value - fee},${p.requestId}::uuid) returning *`);
      if (value - fee > 0) await tx.execute(sql`insert into public.earnings_ledger(user_id,amount_minor,reason,ref,available_at)
        values(${receiver}::uuid,${value - fee},'gift_received',${gift.id}::uuid,now()+make_interval(days=>${Number(s.hold_days)}))`);
      // Shown in the chat like any message, so both people see it and Realtime delivers it.
      const [message] = await tx.execute(sql`insert into public.messages(conversation_id,sender_id,client_message_id,content,gift_id)
        values(${p.conversationId}::uuid,${userId}::uuid,${p.requestId}::uuid,${`${type.emoji} ${type.name_ar} · ${type.name_en}`},${gift.id}::uuid) returning id,content,created_at`);
      await tx.execute(sql`insert into public.notifications(user_id,kind,target_id) values(${receiver}::uuid,'gift',${p.conversationId}::uuid)`);
      return { gift, messageId: message.id, replayed: false };
    });
  }
}

@Controller('earnings')
@UseGuards(AuthGuard)
export class EarningsController {
  constructor(private readonly database: Database) {}

  /** Why the member can or can't withdraw right now, in one place. */
  private async eligibility(db: any, userId: string, s: any) {
    const [me] = await db.execute(sql`select (verified_at is not null) as verified,visible and suspended_at is null as active,
      exists(select 1 from public.reports r where r.subject_id=${userId}::uuid and r.status='open') as under_review from public.profiles where id=${userId}::uuid`);
    if (!me?.active) return { canWithdraw: false, reason: 'account_inactive', verified: Boolean(me?.verified) };
    if (s.verified_only && !me.verified) return { canWithdraw: false, reason: 'verification_required', verified: false };
    if (me.under_review) return { canWithdraw: false, reason: 'under_review', verified: Boolean(me.verified) };
    return { canWithdraw: true, reason: null, verified: Boolean(me.verified) };
  }

  @Get() async summary(@UserId() userId: string) {
    const db: any = this.database.db;
    const s = await giftSettings(db);
    const [b] = await db.execute(balances(userId));
    return {
      currency: 'JOD', minorDigits: 3,
      availableMinor: Number(b.available_minor), heldMinor: Number(b.held_minor), nextReleaseAt: b.next_release_at,
      minWithdrawalMinor: Number(s.min_withdrawal_minor), feePercent: Number(s.fee_percent), holdDays: Number(s.hold_days),
      ...(await this.eligibility(db, userId, s)),
      payoutMethods: await db.execute(sql`select method,account,holder_name,updated_at from public.payout_methods where user_id=${userId}::uuid order by method`),
      history: await db.execute(sql`select id,amount_minor,reason,available_at,created_at from public.earnings_ledger where user_id=${userId}::uuid order by created_at desc,id desc limit 50`),
      withdrawals: await db.execute(sql`select id,amount_minor,method,account,status,payout_reference,reject_reason,created_at,resolved_at from public.withdrawals where user_id=${userId}::uuid order by created_at desc limit 20`),
    };
  }

  @Put('payout-methods/:method') async saveMethod(@UserId() userId: string, @Param('method') rawMethod: string, @Body() raw: unknown) {
    const method = parse(z.enum(METHODS), rawMethod);
    const p = parse(z.object({ account: z.string().trim().min(3).max(40), holderName: z.string().trim().min(2).max(80) }).strict(), raw);
    await this.database.active(userId);
    const account = normalizePayoutAccount(method, p.account);
    await this.database.db.execute(sql`insert into public.payout_methods(user_id,method,account,holder_name) values(${userId}::uuid,${method},${account},${p.holderName})
      on conflict(user_id,method) do update set account=excluded.account,holder_name=excluded.holder_name,updated_at=now()`);
    return { method, account, holderName: p.holderName };
  }

  @Delete('payout-methods/:method') async removeMethod(@UserId() userId: string, @Param('method') rawMethod: string) {
    const method = parse(z.enum(METHODS), rawMethod);
    await this.database.db.execute(sql`delete from public.payout_methods where user_id=${userId}::uuid and method=${method}`);
    return { ok: true };
  }

  @Post('withdrawals') async withdraw(@UserId() userId: string, @Body() raw: unknown) {
    const p = parse(z.object({ amountMinor: z.number().int().positive().refine(v => v % 10 === 0, 'JOD amounts must end in 0'), method: z.enum(METHODS), requestId: uuid }).strict(), raw);
    return this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'earnings:' + userId},0))`);
      const [again] = await tx.execute(sql`select id,amount_minor,method,status from public.withdrawals where user_id=${userId}::uuid and request_id=${p.requestId}::uuid`);
      if (again) return again;
      const s = await giftSettings(tx);
      const e = await this.eligibility(tx, userId, s);
      if (!e.canWithdraw) throw new ForbiddenException({ message: 'Withdrawal not allowed', reason: e.reason });
      if (p.amountMinor < Number(s.min_withdrawal_minor)) throw new BadRequestException({ message: 'Below the minimum withdrawal', minWithdrawalMinor: Number(s.min_withdrawal_minor) });
      const [method] = await tx.execute(sql`select account,holder_name from public.payout_methods where user_id=${userId}::uuid and method=${p.method}`);
      if (!method) throw new BadRequestException('Add this payout method in settings first');
      const [pending] = await tx.execute(sql`select 1 from public.withdrawals where user_id=${userId}::uuid and status='pending'`);
      if (pending) throw new ConflictException('You already have a withdrawal waiting');
      const [b] = await tx.execute(balances(userId));
      if (Number(b.available_minor) < p.amountMinor) throw new BadRequestException({ message: 'Not enough available balance', availableMinor: Number(b.available_minor) });
      const [w] = await tx.execute(sql`insert into public.withdrawals(user_id,amount_minor,method,account,holder_name,request_id)
        values(${userId}::uuid,${p.amountMinor},${p.method},${method.account},${method.holder_name},${p.requestId}::uuid) returning id,amount_minor,method,account,status,created_at`);
      await tx.execute(sql`insert into public.earnings_ledger(user_id,amount_minor,reason,ref) values(${userId}::uuid,${-p.amountMinor},'withdrawal',${w.id}::uuid)`);
      return w;
    });
  }

  @Post('withdrawals/:id/cancel') async cancel(@UserId() userId: string, @Param('id') rawId: string) {
    const id = parse(uuid, rawId);
    return this.database.db.transaction(async (tx: any) => {
      const [w] = await tx.execute(sql`update public.withdrawals set status='cancelled',resolved_at=now() where id=${id}::uuid and user_id=${userId}::uuid and status='pending' returning id,amount_minor`);
      if (!w) throw new NotFoundException('Pending withdrawal not found');
      await tx.execute(sql`insert into public.earnings_ledger(user_id,amount_minor,reason,ref) values(${userId}::uuid,${Number(w.amount_minor)},'withdrawal_reversed',${id}::uuid)`);
      return { id, status: 'cancelled' };
    });
  }
}

@Controller('admin/gifts')
@UseGuards(AuthGuard)
export class AdminGiftsController {
  constructor(private readonly database: Database) {}

  @Get() async overview(@UserId() userId: string) {
    await this.database.admin(userId);
    const db: any = this.database.db;
    const [stats] = await db.execute(sql`select
      (select count(*)::int from public.gifts where created_at>now()-interval '30 days') as gifts_30d,
      (select coalesce(sum(value_minor),0)::int from public.gifts where created_at>now()-interval '30 days') as gift_value_30d,
      (select coalesce(sum(fee_minor),0)::int from public.gifts where created_at>now()-interval '30 days') as fees_30d,
      (select coalesce(sum(amount_minor),0)::int from public.earnings_ledger) as owed_to_members,
      (select coalesce(sum(amount_minor),0)::int from public.withdrawals where status='pending') as pending_withdrawals,
      (select coalesce(sum(amount_minor),0)::int from public.withdrawals where status='paid' and resolved_at>now()-interval '30 days') as paid_30d`);
    return {
      settings: await giftSettings(db),
      giftTypes: await db.execute(sql`select * from public.gift_types order by sort_order,value_minor`),
      stats,
      // Lowest price per coin across JOD packs, so staff can see whether gift coin costs cover gift value.
      cheapestFilsPerCoin: Number((await db.execute(sql`select min(r.amount_minor::numeric/k.coins) as v from public.coin_packs k join public.coin_pack_prices r on r.pack_id=k.id where r.currency='JOD' and k.active`))[0]?.v ?? 0),
      withdrawals: await db.execute(sql`select w.id,w.user_id,p.display_name,(p.verified_at is not null) as verified,w.amount_minor,w.method,w.account,w.holder_name,w.status,w.created_at,
          (select count(*)::int from public.reports r where r.subject_id=w.user_id and r.status='open') as open_reports,
          (select count(*)::int from public.gifts g where g.receiver_id=w.user_id) as gifts_received,
          (select count(distinct g.sender_id)::int from public.gifts g where g.receiver_id=w.user_id) as distinct_senders
        from public.withdrawals w join public.profiles p on p.id=w.user_id
        order by (w.status='pending') desc,w.created_at desc limit 100`),
    };
  }

  @Put('settings') async saveSettings(@UserId() userId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const p = parse(z.object({ enabled: z.boolean(), feePercent: z.number().min(0).max(50), holdDays: z.number().int().min(0).max(60),
      minWithdrawalMinor: z.number().int().positive().refine(v => v % 10 === 0), verifiedOnly: z.boolean() }).strict(), raw);
    await this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`update public.gift_settings set enabled=${p.enabled},fee_percent=${p.feePercent},hold_days=${p.holdDays},
        min_withdrawal_minor=${p.minWithdrawalMinor},verified_only=${p.verifiedOnly},updated_by=${userId}::uuid,updated_at=now()`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${`gift_settings:${p.enabled ? 'on' : 'off'}:fee=${p.feePercent}`})`);
    });
    return { ok: true };
  }

  @Put('types/:id') async saveType(@UserId() userId: string, @Param('id') rawId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const id = parse(z.string().regex(/^[a-z0-9_]{2,40}$/), rawId);
    const p = parse(z.object({ nameAr: z.string().trim().min(1).max(40), nameEn: z.string().trim().min(1).max(40), emoji: z.string().min(1).max(8),
      coinCost: z.number().int().min(1).max(1000000), valueMinor: z.number().int().positive().refine(v => v % 10 === 0), sortOrder: z.number().int().min(0).max(100).default(0), active: z.boolean() }).strict(), raw);
    const db: any = this.database.db;
    const [cheapest] = await db.execute(sql`select min(r.amount_minor::numeric/k.coins) as v from public.coin_packs k join public.coin_pack_prices r on r.pack_id=k.id where r.currency='JOD' and k.active`);
    // Otherwise members could buy cheap coins, gift them to a second account and withdraw more than they paid.
    if (cheapest?.v && p.coinCost * Number(cheapest.v) < p.valueMinor)
      throw new BadRequestException({ message: 'Coin cost is worth less than the gift value at the cheapest coin pack', minimumCoinCost: Math.ceil(p.valueMinor / Number(cheapest.v)) });
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`insert into public.gift_types(id,name_ar,name_en,emoji,coin_cost,value_minor,sort_order,active) values(${id},${p.nameAr},${p.nameEn},${p.emoji},${p.coinCost},${p.valueMinor},${p.sortOrder},${p.active})
        on conflict(id) do update set name_ar=excluded.name_ar,name_en=excluded.name_en,emoji=excluded.emoji,coin_cost=excluded.coin_cost,value_minor=excluded.value_minor,sort_order=excluded.sort_order,active=excluded.active`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,${'gift_type:' + id})`);
    });
    return { ok: true };
  }

  /** Staff send the money themselves (CliQ / Zain Cash / Orange Money), then record the transfer reference here. */
  @Post('withdrawals/:id/paid') async markPaid(@UserId() userId: string, @Param('id') rawId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const id = parse(uuid, rawId);
    const p = parse(z.object({ payoutReference: z.string().trim().min(4).max(120) }).strict(), raw);
    return this.database.db.transaction(async (tx: any) => {
      const [dup] = await tx.execute(sql`select id from public.withdrawals where payout_reference=${p.payoutReference}`);
      if (dup) throw new ConflictException('This transfer reference is already used');
      const [w] = await tx.execute(sql`update public.withdrawals set status='paid',payout_reference=${p.payoutReference},reviewer_id=${userId}::uuid,resolved_at=now()
        where id=${id}::uuid and status='pending' returning user_id`);
      if (!w) throw new NotFoundException('Pending withdrawal not found');
      await tx.execute(sql`insert into public.audit_logs(actor_id,action,target_id) values(${userId}::uuid,'withdrawal:paid',${id}::uuid)`);
      await tx.execute(sql`insert into public.notifications(user_id,kind,target_id) values(${w.user_id}::uuid,'payout',${id}::uuid)`);
      return { id, status: 'paid' };
    });
  }

  @Post('withdrawals/:id/reject') async reject(@UserId() userId: string, @Param('id') rawId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const id = parse(uuid, rawId);
    const p = parse(z.object({ reason: z.string().trim().min(3).max(300) }).strict(), raw);
    return this.database.db.transaction(async (tx: any) => {
      const [w] = await tx.execute(sql`update public.withdrawals set status='rejected',reject_reason=${p.reason},reviewer_id=${userId}::uuid,resolved_at=now()
        where id=${id}::uuid and status='pending' returning user_id,amount_minor`);
      if (!w) throw new NotFoundException('Pending withdrawal not found');
      // The money goes back to the member's available balance.
      await tx.execute(sql`insert into public.earnings_ledger(user_id,amount_minor,reason,ref,actor_id) values(${w.user_id}::uuid,${Number(w.amount_minor)},'withdrawal_reversed',${id}::uuid,${userId}::uuid)`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action,target_id) values(${userId}::uuid,'withdrawal:rejected',${id}::uuid)`);
      await tx.execute(sql`insert into public.notifications(user_id,kind,target_id) values(${w.user_id}::uuid,'payout',${id}::uuid)`);
      return { id, status: 'rejected' };
    });
  }
}
