import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse } from './common';
import { Database } from './database';
import { grantCoins } from './coins';
import { recommendationsQuery } from './discovery';

const DEFAULT_TZ = 'Asia/Amman';
const validZone = (tz: unknown) => { try { new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); return true; } catch { return false; } };
/** Calendar date (YYYY-MM-DD) in a time zone. */
export const dayIn = (timeZone: string, at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
export const previousDay = (day: string) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/** The member's own "today", from their notification time zone (default Asia/Amman). */
async function localDay(db: any, userId: string) {
  const [p] = await db.execute(sql`select timezone from public.notification_preferences where user_id=${userId}::uuid`);
  const tz = p?.timezone && validZone(p.timezone) ? p.timezone : DEFAULT_TZ;
  return { tz, day: dayIn(tz) };
}
async function settings(db: any) {
  const [s] = await db.execute(sql`select * from public.engagement_settings`);
  return s;
}
/** Same picks all day, different each day: order candidates by a hash of (member, day, candidate). */
export function choosePicks(userId: string, day: string, candidateIds: string[], count: number) {
  const rank = (id: string) => createHash('sha256').update(`${userId}|${day}|${id}`).digest('hex');
  return [...candidateIds].sort((a, b) => rank(a).localeCompare(rank(b))).slice(0, count);
}

@Controller('engagement')
@UseGuards(AuthGuard)
export class EngagementController {
  constructor(private readonly database: Database) {}

  /** What is waiting for the member today: real counts only. */
  @Get('today') async today(@UserId() userId: string) {
    await this.database.active(userId);
    const db: any = this.database.db;
    const { day } = await localDay(db, userId);
    const s = await settings(db);
    // The latest check-in from today or yesterday keeps the streak alive; anything older has lapsed.
    const [checkin] = await db.execute(sql`select streak,(day=${day}::date) as is_today from public.daily_checkins
      where user_id=${userId}::uuid and day in (${day}::date,${previousDay(day)}::date) order by day desc limit 1`);
    const checkedIn = Boolean(checkin?.is_today);
    const streak = checkin ? Number(checkin.streak) : 0;
    const every = Number(s.streak_bonus_every);
    const nextStreak = streak + 1; // streak value at the next check-in (today, or tomorrow if already done)
    const checkInsToBonus = nextStreak % every === 0 ? 1 : every - (nextStreak % every) + 1;
    const [counts] = await db.execute(sql`select
      (select count(*)::int from public.likes l join public.profiles p on p.id=l.sender_id
        where l.receiver_id=${userId}::uuid and p.visible and p.suspended_at is null
          and not exists(select 1 from public.likes back where back.sender_id=${userId}::uuid and back.receiver_id=l.sender_id)
          and not exists(select 1 from public.blocks b where (b.blocker_id=l.sender_id and b.blocked_id=l.receiver_id) or (b.blocker_id=l.receiver_id and b.blocked_id=l.sender_id))) as likes_waiting,
      (select count(*)::int from public.conversations c join public.profiles a on a.id=c.member_a join public.profiles b on b.id=c.member_b
        where ${userId}::uuid in (c.member_a,c.member_b) and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
          and not exists(select 1 from public.blocks x where (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or (x.blocker_id=c.member_b and x.blocked_id=c.member_a))
          and not exists(select 1 from public.messages m where m.conversation_id=c.id)) as new_matches,
      (select count(*)::int from public.conversations c join public.profiles a on a.id=c.member_a join public.profiles b on b.id=c.member_b
        cross join lateral (select sender_id from public.messages m where m.conversation_id=c.id order by created_at desc,id desc limit 1) last
        where ${userId}::uuid in (c.member_a,c.member_b) and last.sender_id<>${userId}::uuid and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
          and not exists(select 1 from public.blocks x where (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or (x.blocker_id=c.member_b and x.blocked_id=c.member_a))) as replies_waiting`);
    return {
      day, checkedIn, streak, checkInsToBonus,
      nextReward: checkedIn ? null : Number(s.checkin_coins) + (nextStreak % every === 0 ? Number(s.streak_bonus_coins) : 0),
      likesWaiting: counts.likes_waiting, newMatches: counts.new_matches, repliesWaiting: counts.replies_waiting,
    };
  }

  /** Once per local day. Coins come from the same ledger as purchases, keyed by the day. */
  @Post('check-in') async checkIn(@UserId() userId: string) {
    await this.database.active(userId);
    return this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'checkin:' + userId},0))`);
      const { day } = await localDay(tx, userId);
      const [existing] = await tx.execute(sql`select streak,coins from public.daily_checkins where user_id=${userId}::uuid and day=${day}::date`);
      if (existing) return { alreadyCheckedIn: true, day, streak: Number(existing.streak), coinsEarned: Number(existing.coins) };
      const s = await settings(tx);
      const [prev] = await tx.execute(sql`select streak from public.daily_checkins where user_id=${userId}::uuid and day=${previousDay(day)}::date`);
      const streak = prev ? Number(prev.streak) + 1 : 1;
      const bonus = streak % Number(s.streak_bonus_every) === 0 ? Number(s.streak_bonus_coins) : 0;
      const coins = Number(s.checkin_coins) + bonus;
      await tx.execute(sql`insert into public.daily_checkins(user_id,day,streak,coins) values(${userId}::uuid,${day}::date,${streak},${coins})`);
      await grantCoins(tx, userId, coins, 'checkin', day, bonus ? `streak ${streak}` : '');
      const [w] = await tx.execute(sql`select balance from public.coin_wallets where user_id=${userId}::uuid`);
      return { alreadyCheckedIn: false, day, streak, coinsEarned: coins, streakBonus: bonus, balance: Number(w?.balance ?? 0) };
    });
  }

  /** A short list chosen once per local day from the member's real recommendations. */
  @Get('daily-picks') async dailyPicks(@UserId() userId: string) {
    await this.database.active(userId);
    const db: any = this.database.db;
    const { day } = await localDay(db, userId);
    let [row] = await db.execute(sql`select picks from public.daily_picks where user_id=${userId}::uuid and day=${day}::date`);
    if (!row) {
      const s = await settings(db);
      const candidates = await db.execute(recommendationsQuery(userId, 30));
      const ids = choosePicks(userId, day, candidates.map((c: any) => String(c.id)), Number(s.daily_picks));
      await db.execute(sql`insert into public.daily_picks(user_id,day,picks) values(${userId}::uuid,${day}::date,${`{${ids.join(',')}}`}::uuid[]) on conflict do nothing`);
      [row] = await db.execute(sql`select picks from public.daily_picks where user_id=${userId}::uuid and day=${day}::date`);
    }
    const ids: string[] = (Array.isArray(row.picks) ? row.picks : String(row.picks).replace(/[{}]/g, '').split(',')).filter(Boolean);
    if (!ids.length) return { day, picks: [] };
    // Re-check eligibility now: someone may have hidden, been suspended or blocked since this morning.
    const people = await db.execute(sql`select p.id,p.display_name,p.country,p.city,p.bio,p.goals,p.interests,(p.verified_at is not null) as verified,
        extract(year from age(p.birth_date))::int as age,
        exists(select 1 from public.likes l where l.sender_id=${userId}::uuid and l.receiver_id=p.id) as liked
      from public.profiles p
      where p.id = any(${`{${ids.join(',')}}`}::uuid[]) and p.visible and p.suspended_at is null
        and not exists(select 1 from public.blocks b where (b.blocker_id=${userId}::uuid and b.blocked_id=p.id) or (b.blocker_id=p.id and b.blocked_id=${userId}::uuid))`);
    const order = new Map(ids.map((id, i) => [id, i]));
    return { day, picks: people.sort((a: any, b: any) => order.get(String(a.id))! - order.get(String(b.id))!) };
  }
}

const settingsSchema = z.object({
  checkinCoins: z.number().int().min(0).max(100),
  streakBonusEvery: z.number().int().min(2).max(60),
  streakBonusCoins: z.number().int().min(0).max(1000),
  dailyPicks: z.number().int().min(1).max(20),
  remindersEnabled: z.boolean(),
  reminderAfterHours: z.number().int().min(2).max(168),
  maxRemindersPerDay: z.number().int().min(0).max(5),
}).strict();

@Controller('admin/engagement')
@UseGuards(AuthGuard)
export class AdminEngagementController {
  constructor(private readonly database: Database) {}
  @Get() async overview(@UserId() userId: string) {
    await this.database.admin(userId);
    const db: any = this.database.db;
    const today = dayIn(DEFAULT_TZ);
    const [stats] = await db.execute(sql`select
      (select count(*)::int from public.daily_checkins where day=${today}::date) as checkins_today,
      (select count(*)::int from public.daily_checkins where day=${previousDay(today)}::date) as checkins_yesterday,
      (select count(*)::int from public.daily_checkins where day=${today}::date and streak>=7) as streaks_7_plus,
      (select count(*)::int from public.reminder_log where sent_at>now()-interval '24 hours') as reminders_24h,
      (select count(*)::int from public.daily_picks where day=${today}::date) as picks_today`);
    return { settings: await settings(db), stats, statsDay: today };
  }
  @Put() async save(@UserId() userId: string, @Body() raw: unknown) {
    await this.database.admin(userId);
    const p = parse(settingsSchema, raw);
    await this.database.db.transaction(async (tx: any) => {
      await tx.execute(sql`update public.engagement_settings set checkin_coins=${p.checkinCoins},streak_bonus_every=${p.streakBonusEvery},
        streak_bonus_coins=${p.streakBonusCoins},daily_picks=${p.dailyPicks},reminders_enabled=${p.remindersEnabled},
        reminder_after_hours=${p.reminderAfterHours},max_reminders_per_day=${p.maxRemindersPerDay},updated_by=${userId}::uuid,updated_at=now()`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action) values(${userId}::uuid,'engagement_settings:update')`);
    });
    return { ok: true };
  }
}
