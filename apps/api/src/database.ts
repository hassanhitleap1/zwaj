import { Injectable, OnModuleDestroy, ForbiddenException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { required } from './common';
@Injectable()
export class Database implements OnModuleDestroy {
  private pool=postgres(required('DATABASE_URL'),{
    max:Number(process.env.DB_POOL_MAX ?? 10), prepare:false,
    ssl:process.env.DATABASE_SSL==='true'?'require':false,
    connect_timeout:10, idle_timeout:30
  });
  readonly db=drizzle(this.pool);
  async onModuleDestroy(){await this.pool.end({timeout:5});}
  async active(userId:string){
    const rows=await this.db.execute(sql`select id from public.profiles where id=${userId}::uuid and visible and suspended_at is null`);
    if(!rows.length) throw new ForbiddenException('Complete or reactivate your profile first');
  }
  async admin(userId:string){
    const rows=await this.db.execute(sql`select user_id from public.admins where user_id=${userId}::uuid`);
    if(!rows.length) throw new ForbiddenException('Administrator required');
  }
}
