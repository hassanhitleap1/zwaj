import { Body, Controller, Get, Put, Post, UseGuards, NotFoundException, ForbiddenException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, country, dob } from './common';
import { Database } from './database';

const profileSchema=z.object({
  displayName:z.string().trim().min(2).max(60), birthDate:dob,
  gender:z.enum(['male','female']),country,city:z.string().trim().min(1).max(80),
  bio:z.string().trim().max(1000).default(''),
  maritalStatus:z.enum(['single','divorced','widowed','other']).default('single'),
  goals:z.string().trim().max(500).default(''),
  interests:z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  visible:z.boolean().default(true)
}).strict();
const prefsSchema=z.object({
  minAge:z.number().int().min(18).max(100),maxAge:z.number().int().min(18).max(100),
  countries:z.array(country).max(30).default([])
}).strict().refine(v=>v.minAge<=v.maxAge,'Invalid age range');
@Controller('profiles')
@UseGuards(AuthGuard)
export class ProfileController {
  constructor(private readonly database:Database){}
  @Get('me') async get(@UserId() userId:string){
    const [profile]=await this.database.db.execute(sql`select p.*, extract(year from age(p.birth_date))::int as age from public.profiles p where id=${userId}::uuid`);
    if(!profile) throw new NotFoundException('Profile not created');
    const [preferences]=await this.database.db.execute(sql`select min_age,max_age,countries from public.preferences where user_id=${userId}::uuid`);
    return {profile,preferences};
  }
  @Put('me') async put(@UserId() userId:string,@Body() raw:unknown){
    const p=parse(profileSchema,raw);
    const [profile]=await this.database.db.execute(sql`
      insert into public.profiles(id,display_name,birth_date,gender,country,city,bio,marital_status,goals,interests,visible)
      values(${userId}::uuid,${p.displayName},${p.birthDate}::date,${p.gender},${p.country},${p.city},${p.bio},${p.maritalStatus},${p.goals},array(select jsonb_array_elements_text(${JSON.stringify(p.interests)}::jsonb)),${p.visible})
      on conflict(id) do update set display_name=excluded.display_name,country=excluded.country,city=excluded.city,bio=excluded.bio,
      marital_status=excluded.marital_status,goals=excluded.goals,interests=excluded.interests,visible=excluded.visible,updated_at=now()
      where profiles.suspended_at is null and profiles.birth_date=excluded.birth_date and profiles.gender=excluded.gender
      returning *`);
    if(!profile) throw new ForbiddenException('Suspended account or identity field change requires support');
    await this.database.db.execute(sql`insert into public.preferences(user_id) values(${userId}::uuid) on conflict do nothing`);
    return {profile};
  }
  @Post('photo-visibility') async photoVisibility(@UserId() userId:string,@Body() raw:unknown){
    const {visibility}=parse(z.object({visibility:z.enum(['private','matches'])}).strict(),raw);
    const [profile]=await this.database.db.execute(sql`update public.profiles set photo_visibility=${visibility},updated_at=now()
      where id=${userId}::uuid and suspended_at is null returning photo_visibility`);
    if(!profile) throw new ForbiddenException('Profile unavailable');
    return profile;
  }
  @Put('preferences') async preferences(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const p=parse(prefsSchema,raw);
    const [preferences]=await this.database.db.execute(sql`
      insert into public.preferences(user_id,min_age,max_age,countries) values(${userId}::uuid,${p.minAge},${p.maxAge},array(select jsonb_array_elements_text(${JSON.stringify(p.countries)}::jsonb)))
      on conflict(user_id) do update set min_age=excluded.min_age,max_age=excluded.max_age,countries=excluded.countries returning min_age,max_age,countries`);
    return {preferences};
  }
}
