import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Db } from './database';

export type NotificationKind = 'like' | 'match' | 'message' | 'verification' | 'subscription' | 'reminder' | 'gift' | 'payout';

/**
 * Stores an in-app notification and its push outbox row together.
 * Call inside a transaction so one never exists without the other.
 */
export async function notify(tx: Db, userId: string, kind: NotificationKind, targetId: string | null = null) {
  const id = randomUUID();
  await tx.execute(sql`insert into notifications(id,user_id,kind,target_id) values(${id},${userId},${kind},${targetId})`);
  await tx.execute(sql`insert into notification_outbox(id,notification_id,user_id,kind,target_id)
    values(${randomUUID()},${id},${userId},${kind},${targetId})`);
  return id;
}
