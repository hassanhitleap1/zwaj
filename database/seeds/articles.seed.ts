/**
 * Seed 200 editorial TOPICS as drafts. No article body is fabricated.
 * Run: npm run seed:editorial
 * DATABASE_URL is required; run migration first.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
const topics=JSON.parse(readFileSync(fileURLToPath(new URL('./article-topics.json',import.meta.url)),'utf8')) as Array<{
 seed_key:string;category_slug:string;title_ar:string;topic_en:string;
}>;
const cats=JSON.parse(readFileSync(fileURLToPath(new URL('./categories.json',import.meta.url)),'utf8')) as Array<{slug:string;ar:string;en:string}>;
if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const db=postgres(process.env.DATABASE_URL,{max:1,prepare:false,ssl:process.env.DATABASE_SSL==='true'?'require':false});
try{
 await db.begin(async tx=>{
  for(const c of cats){
   const [cat]=await tx`insert into public.article_categories(slug) values(${c.slug}) on conflict(slug) do update set slug=excluded.slug returning id`;
   await tx`insert into public.article_category_translations(category_id,locale,name) values(${cat.id}::uuid,'ar',${c.ar}),(${cat.id}::uuid,'en',${c.en}) on conflict(category_id,locale) do nothing`;
  }
  for(const t of topics){
   // An existing editorial record is never overwritten.
   const [cat]=await tx`select id from public.article_categories where slug=${t.category_slug}`;
   const [article]=await tx`insert into public.articles(seed_key,category_id,status) values(${t.seed_key},${cat.id}::uuid,'draft') on conflict(seed_key) do update set seed_key=excluded.seed_key returning id`;
   const slug=t.seed_key;
   await tx`insert into public.article_translations(article_id,locale,title,slug,excerpt,sections,direct_answer,meta_title,meta_description,primary_keyword)
    values(${article.id}::uuid,'ar',${t.title_ar},${slug},'','[]'::jsonb,'','','',${t.title_ar})
    on conflict(article_id,locale) do nothing`;
   // Do NOT write an English translation that has not been produced and reviewed.
  }
 });
 console.log('Seeded '+topics.length+' unique draft topic records; 0 published articles.');
}finally{await db.end();}
