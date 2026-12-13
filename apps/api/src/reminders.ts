import { sql } from 'drizzle-orm';
import type { Db } from './database';
import { notify } from './notify';
import { isDuplicate } from './database';

/**
 * Queues reminders about real waiting conversations only. Run periodically by the notification worker.
 * Respects the admin switch, member opt-out, blocks, suspensions and a per-day cap.
 */
export async function enqueueEngagementReminders(db: Db): Promise<number> {
  return db.transaction(async tx => {
    await tx.lock('reminders');
    const [s] = await tx.execute(sql`select * from engagement_settings`);
    if (!s.reminders_enabled || Number(s.max_reminders_per_day) === 0) return 0;
    const cutoff = sql`now(3) - interval ${Number(s.reminder_after_hours)} hour`;
    const recent = sql`now(3) - interval 14 day`;
    const rows = await tx.execute(sql`
      select k.user_id,k.reason,k.ref_id,k.conversation_id from (
        -- A mutual match nobody has written to yet: remind both members.
        select c.member_a as user_id,'no_first_message' as reason,c.id as ref_id,c.id as conversation_id,c.created_at as since
          from conversations c where c.created_at<${cutoff} and c.created_at>${recent}
          and not exists(select 1 from messages x where x.conversation_id=c.id)
        union all
        select c.member_b,'no_first_message',c.id,c.id,c.created_at
          from conversations c where c.created_at<${cutoff} and c.created_at>${recent}
          and not exists(select 1 from messages x where x.conversation_id=c.id)
        union all
        -- The latest message came from the other person and has waited for a reply.
        select if(c.member_a=l.sender_id,c.member_b,c.member_a),'reply_waiting',l.id,c.id,l.created_at
          from conversations c join messages l on l.id=(select x.id from messages x where x.conversation_id=c.id order by x.created_at desc,x.id desc limit 1)
          where l.created_at<${cutoff} and l.created_at>${recent}
      ) k
      join conversations c on c.id=k.conversation_id
      join profiles a on a.id=c.member_a
      join profiles b on b.id=c.member_b
      left join notification_preferences np on np.user_id=k.user_id
      where a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
        and coalesce(np.reminders,1)
        and not exists(select 1 from blocks x where (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or (x.blocker_id=c.member_b and x.blocked_id=c.member_a))
        and not exists(select 1 from reminder_log r where r.user_id=k.user_id and r.reason=k.reason and r.ref_id=k.ref_id)
      order by k.user_id,k.since`);
    const sent = new Map<string, number>();
    let inserted = 0;
    for (const row of rows) {
      if (!sent.has(row.user_id)) {
        const [today] = await tx.execute(sql`select count(*) as count from reminder_log where user_id=${row.user_id} and sent_at>now(3)-interval 24 hour`);
        sent.set(row.user_id, Number(today.count));
      }
      if (sent.get(row.user_id)! >= Number(s.max_reminders_per_day)) continue;
      try {
        await tx.execute(sql`insert into reminder_log(user_id,reason,ref_id,conversation_id) values(${row.user_id},${row.reason},${row.ref_id},${row.conversation_id})`);
      } catch (error) {
        if (isDuplicate(error)) continue;
        throw error;
      }
      await notify(tx, row.user_id, 'reminder', row.conversation_id);
      sent.set(row.user_id, sent.get(row.user_id)! + 1);
      inserted++;
    }
    return inserted;
  });
}
