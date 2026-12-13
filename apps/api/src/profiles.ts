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
  heightCm:z.number().int().min(100).max(230).nullable().optional(),
  weightKg:z.number().int().min(30).max(300).nullable().optional(),
  profession:z.string().trim().max(100).nullable().optional(),
  nationality:country.nullable().optional(),
  educationLevel:z.enum(['secondary','diploma','bachelor','master','doctorate','other']).nullable().optional(),
  marriageType:z.enum(['traditional','special_conditions','discuss']).nullable().optional(),
  acceptsPolygamy:z.enum(['yes','no','discuss']).nullable().optional(),
  hijabPreference:z.enum(['wears','does_not_wear','prefer_not_to_say']).nullable().optional(),
  religion:z.string().trim().max(40).nullable().optional(),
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
    const [profile]=await this.database.db.execute(sql`select p.*, timestampdiff(year,p.birth_date,curdate()) as age from profiles p where id=${userId}`);
    if(!profile) throw new NotFoundException('Profile not created');
    const [preferences]=await this.database.db.execute(sql`select min_age,max_age,countries from preferences where user_id=${userId}`);
    return {profile,preferences};
  }
  @Put('me') async put(@UserId() userId:string,@Body() raw:unknown){
    const p=parse(profileSchema,raw);
    return this.database.db.transaction(async tx=>{
      await tx.lock('profile:'+userId);
      const interests=JSON.stringify(p.interests);
      const [current]=await tx.execute(sql`select suspended_at,date_format(birth_date,'%Y-%m-%d') as birth_day,gender from profiles where id=${userId} for update`);
      if(!current) await tx.execute(sql`
        insert into profiles(id,display_name,birth_date,gender,country,city,bio,marital_status,goals,interests,visible,height_cm,weight_kg,profession,nationality,education_level,marriage_type,accepts_polygamy,hijab_preference,religion)
        values(${userId},${p.displayName},${p.birthDate},${p.gender},${p.country},${p.city},${p.bio},${p.maritalStatus},${p.goals},${interests},${p.visible},${p.heightCm??null},${p.weightKg??null},${p.profession??null},${p.nationality??null},${p.educationLevel??null},${p.marriageType??null},${p.acceptsPolygamy??null},${p.gender==='female'?(p.hijabPreference??null):null},${p.religion??null})`);
      else {
        if(current.suspended_at||current.birth_day!==p.birthDate||current.gender!==p.gender) throw new ForbiddenException('Suspended account or identity field change requires support');
        await tx.execute(sql`update profiles set display_name=${p.displayName},country=${p.country},city=${p.city},bio=${p.bio},
          marital_status=${p.maritalStatus},goals=${p.goals},interests=${interests},visible=${p.visible},
          height_cm=${p.heightCm===undefined?sql`height_cm`:p.heightCm},weight_kg=${p.weightKg===undefined?sql`weight_kg`:p.weightKg},profession=${p.profession===undefined?sql`profession`:p.profession},nationality=${p.nationality===undefined?sql`nationality`:p.nationality},
          education_level=${p.educationLevel===undefined?sql`education_level`:p.educationLevel},marriage_type=${p.marriageType===undefined?sql`marriage_type`:p.marriageType},accepts_polygamy=${p.acceptsPolygamy===undefined?sql`accepts_polygamy`:p.acceptsPolygamy},
          hijab_preference=${p.gender==='female'?(p.hijabPreference===undefined?sql`hijab_preference`:p.hijabPreference):null},religion=${p.religion===undefined?sql`religion`:p.religion},updated_at=now(3) where id=${userId}`);
      }
      await tx.execute(sql`insert into preferences(user_id) values(${userId}) on duplicate key update user_id=user_id`);
      const [profile]=await tx.execute(sql`select * from profiles where id=${userId}`);
      return {profile};
    });
  }
  @Post('photo-visibility') async photoVisibility(@UserId() userId:string,@Body() raw:unknown){
    const {visibility}=parse(z.object({visibility:z.enum(['private','matches'])}).strict(),raw);
    await this.database.db.execute(sql`update profiles set photo_visibility=${visibility},updated_at=now(3) where id=${userId} and suspended_at is null`);
    const [profile]=await this.database.db.execute(sql`select photo_visibility from profiles where id=${userId} and suspended_at is null`);
    if(!profile) throw new ForbiddenException('Profile unavailable');
    return profile;
  }
  @Put('preferences') async preferences(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const p=parse(prefsSchema,raw);
    await this.database.db.execute(sql`
      insert into preferences(user_id,min_age,max_age,countries) values(${userId},${p.minAge},${p.maxAge},${JSON.stringify(p.countries)})
      on duplicate key update min_age=values(min_age),max_age=values(max_age),countries=values(countries)`);
    const [preferences]=await this.database.db.execute(sql`select min_age,max_age,countries from preferences where user_id=${userId}`);
    return {preferences};
  }
}
