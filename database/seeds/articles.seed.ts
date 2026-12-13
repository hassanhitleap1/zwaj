/**
 * Seed 200 editorial TOPICS as drafts. No article body is fabricated.
 * Run: npm run seed:editorial
 * DATABASE_URL is required; run migration first.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
const topics=JSON.parse(readFileSync(fileURLToPath(new URL('./article-topics.json',import.meta.url)),'utf8')) as Array<{
 seed_key:string;category_slug:string;title_ar:string;topic_en:string;
}>;
const cats=JSON.parse(readFileSync(fileURLToPath(new URL('./categories.json',import.meta.url)),'utf8')) as Array<{slug:string;ar:string;en:string}>;
if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const db=await mysql.createConnection({uri:process.env.DATABASE_URL,charset:'utf8mb4'});
try{
 await db.beginTransaction();
 for(const c of cats){
  await db.query('insert into article_categories(id,slug) values(?,?) on duplicate key update slug=slug',[randomUUID(),c.slug]);
  const [[cat]]:any=await db.query('select id from article_categories where slug=?',[c.slug]);
  await db.query("insert into article_category_translations(category_id,locale,name) values(?,'ar',?),(?,'en',?) on duplicate key update name=name",[cat.id,c.ar,cat.id,c.en]);
 }
 for(const t of topics){
  // An existing editorial record is never overwritten.
  const [[cat]]:any=await db.query('select id from article_categories where slug=?',[t.category_slug]);
  await db.query("insert into articles(id,seed_key,category_id,status) values(?,?,?,'draft') on duplicate key update seed_key=seed_key",[randomUUID(),t.seed_key,cat.id]);
  const [[article]]:any=await db.query('select id from articles where seed_key=?',[t.seed_key]);
  // Do NOT write an English translation that has not been produced and reviewed.
  await db.query("insert into article_translations(article_id,locale,title,slug,primary_keyword) values(?,'ar',?,?,?) on duplicate key update title=title",
   [article.id,t.title_ar,t.seed_key,t.title_ar]);
 }
 await db.commit();
 console.log('Seeded '+topics.length+' unique draft topic records; 0 published articles.');
}catch(error){await db.rollback();throw error;}
finally{await db.end();}
