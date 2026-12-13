import { Injectable, OnModuleDestroy, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import mysql from 'mysql2/promise';

/** execute() returns the rows of a SELECT, or { affectedRows } for a write. */
export interface Db {
  execute(query: SQL): Promise<any>;
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}
export interface Tx extends Db {
  /** Named lock held until the transaction ends (replaces pg_advisory_xact_lock). */
  lock(name: string): Promise<void>;
}

const JSON_COLUMNS = new Set(['interests', 'countries', 'picks', 'public_config', 'brands', 'sections', 'secondary_keywords', 'snapshot']);
const dialect = new MySqlDialect();

/** MySQL has no boolean or JSON result types: BOOLEAN columns and tests are width-1 integers. */
function typeCast(field: any, next: () => unknown) {
  if (field.length === 1 && ['TINY', 'LONG', 'LONGLONG'].includes(field.type)) {
    const value = field.string();
    return value === null ? null : value !== '0';
  }
  if (JSON_COLUMNS.has(field.name)) {
    const value = field.string('utf8');
    return value === null ? null : JSON.parse(value);
  }
  return next();
}

export function createDatabase(url: string, options: { max?: number; ssl?: boolean } = {}) {
  const pool = mysql.createPool({
    uri: url, connectionLimit: options.max ?? 10, connectTimeout: 10_000, charset: 'utf8mb4',
    timezone: 'Z', decimalNumbers: true, typeCast,
    // affectedRows counts changed rows only, so "already applied" writes report 0.
    flags: ['-FOUND_ROWS'],
    ...(options.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  pool.on('connection', (connection: any) => connection.query(
    "set time_zone='+00:00', sql_mode='STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION,ERROR_FOR_DIVISION_BY_ZERO', innodb_lock_wait_timeout=10"));

  const run = async (client: { query: (sql: string, values: unknown[]) => Promise<any> }, query: SQL) => {
    const built = dialect.sqlToQuery(query);
    const [result] = await client.query(built.sql, built.params);
    return result;
  };
  // GET_LOCK is server-wide and limited to 64 characters: scope by database and hash.
  const scope = new URL(url).pathname;
  const lockName = (name: string) => createHash('sha1').update(scope + ':' + name).digest('hex');

  async function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const connection = await pool.getConnection();
      const locks: string[] = [];
      const tx: Tx = {
        execute: query => run(connection, query),
        transaction: inner => inner(tx),
        async lock(name) {
          const key = lockName(name);
          const [rows]: any = await connection.query('select get_lock(?,10) as acquired', [key]);
          if (!rows[0].acquired) throw new Error('Lock wait timeout');
          locks.push(key);
        },
      };
      try {
        await connection.query('set transaction isolation level read committed');
        await connection.beginTransaction();
        const result = await work(tx);
        await connection.commit();
        return result;
      } catch (error: any) {
        await connection.rollback();
        if (error?.errno === 1213 && attempt < 3) continue; // deadlock: the whole transaction is safe to retry
        throw error;
      } finally {
        for (const key of locks) await connection.query('select release_lock(?)', [key]);
        connection.release();
      }
    }
  }

  return {
    db: { execute: (query: SQL) => run(pool, query), transaction } as Db,
    close: () => pool.end(),
  };
}

function requiredUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Missing configuration: DATABASE_URL');
  return url;
}

/** True for a unique-key violation, used where Postgres code had "on conflict do nothing". */
export const isDuplicate = (error: unknown) => (error as { errno?: number })?.errno === 1062;

@Injectable()
export class Database implements OnModuleDestroy {
  private connection = createDatabase(requiredUrl(), {
    max: Number(process.env.DB_POOL_MAX ?? 10), ssl: process.env.DATABASE_SSL === 'true',
  });
  readonly db = this.connection.db;
  async onModuleDestroy() { await this.connection.close(); }
  async active(userId: string) {
    const rows = await this.db.execute(sql`select id from profiles where id=${userId} and visible and suspended_at is null`);
    if (!rows.length) throw new ForbiddenException('Complete or reactivate your profile first');
  }
  async admin(userId: string) {
    const rows = await this.db.execute(sql`select user_id from admins where user_id=${userId}`);
    if (!rows.length) throw new ForbiddenException('Administrator required');
  }
}
