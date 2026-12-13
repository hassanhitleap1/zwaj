import { Controller, Get, Post, Param, Query, UseGuards, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid, required } from './common';
import { Database } from './database';

const PAGE_SIZE = 50;

/** Accounts live in Supabase Auth, so listing and activating them needs its server-only admin API. */
@Controller('admin/users')
@UseGuards(AuthGuard)
export class AdminUsersController {
  constructor(private readonly database: Database) {}

  private client: any;
  /** The service_role key bypasses all Supabase security: it stays on the API server. */
  protected accounts() {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new ServiceUnavailableException('SUPABASE_SERVICE_ROLE_KEY is not configured on the API server');
    this.client ||= createClient(required('SUPABASE_URL'), key, { auth: { persistSession: false, autoRefreshToken: false } });
    return this.client.auth.admin;
  }

  @Get() async list(@UserId() userId: string, @Query('page') rawPage?: string) {
    await this.database.admin(userId);
    const page = parse(z.coerce.number().int().min(1).max(10_000).default(1), rawPage);
    const { data, error } = await this.accounts().listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new ServiceUnavailableException('Could not read accounts from Supabase');
    const ids = data.users.map((u: any) => String(u.id));
    const inList = ids.length ? sql.join(ids.map((id: string) => sql`${id}`), sql`,`) : sql`null`;
    const profiles = await this.database.db.execute(sql`select id,display_name,gender,city,country,verified_at,suspended_at from profiles where id in (${inList})`);
    const admins = await this.database.db.execute(sql`select user_id from admins where user_id in (${inList})`);
    const byId = new Map(profiles.map((p: any) => [String(p.id), p]));
    const staff = new Set(admins.map((a: any) => String(a.user_id)));
    const users = data.users.map((u: any) => {
      const p: any = byId.get(u.id);
      return {
        id: u.id, email: u.email ?? u.phone ?? '', confirmed: Boolean(u.email_confirmed_at || u.phone_confirmed_at),
        createdAt: u.created_at, lastSignInAt: u.last_sign_in_at ?? null, isAdmin: staff.has(u.id),
        profile: p ? { name: p.display_name, gender: p.gender, city: p.city, country: p.country, verified: Boolean(p.verified_at), suspended: Boolean(p.suspended_at) } : null,
      };
    }).sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { users, page, hasMore: data.users.length === PAGE_SIZE };
  }

  /** Marks the email as confirmed so the member can sign in without the confirmation message. */
  @Post(':id/activate') async activate(@UserId() userId: string, @Param('id') rawId: string) {
    await this.database.admin(userId);
    const id = parse(uuid, rawId);
    const { error } = await this.accounts().updateUserById(id, { email_confirm: true });
    if (error) {
      if (error.status === 404) throw new NotFoundException('Account not found');
      throw new ServiceUnavailableException('Supabase could not activate this account');
    }
    await this.database.db.execute(sql`insert into audit_logs(actor_id,action,target_id) values(${userId},'user:activate',${id})`);
    return { id, confirmed: true };
  }
}
