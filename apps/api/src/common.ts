import { BadRequestException, UnauthorizedException, CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { Database } from './database';

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error('Missing configuration: ' + name);
  return value;
}
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new BadRequestException({ message: 'Invalid input', issues: result.error.issues.map(i=>({path:i.path.join('.'),message:i.message})) });
  return result.data;
}
export const uuid = z.string().uuid().transform(v=>v.toLowerCase());
export const country = z.string().regex(/^[A-Z]{2}$/);
export const dob = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
  const d=new Date(s+'T00:00:00Z');
  if(!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==s) return false;
  const now=new Date();
  const age=now.getUTCFullYear()-d.getUTCFullYear()-(now.toISOString().slice(5,10)<s.slice(5)?1:0);
  return age>=18 && age<=100;
},'Must be 18–100 years old');
export const boundedLimit = z.coerce.number().int().min(1).max(100).default(30);
type AuthRequest = FastifyRequest & { userId?: string };
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly database: Database) {}
  private auth = createClient(required('SUPABASE_URL'),required('SUPABASE_PUBLISHABLE_KEY'), {auth:{persistSession:false, autoRefreshToken:false}});
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Bearer access token required');
    // Supabase Auth verifies the JWT signature, expiry and user; never trust decoded claims alone.
    const {data,error} = await this.auth.auth.getUser(header.slice(7));
    if(error || !data.user) throw new UnauthorizedException('Invalid or expired token');
    req.userId=data.user.id;
    // Supabase keeps the account; MySQL needs its id for foreign keys.
    await this.database.db.execute(sql`insert into auth_users(id) values(${data.user.id}) on duplicate key update id=id`);
    return true;
  }
}
export const UserId = createParamDecorator((_data:unknown,ctx:ExecutionContext) => ctx.switchToHttp().getRequest<AuthRequest>().userId);
