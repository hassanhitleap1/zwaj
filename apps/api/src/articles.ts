import { Controller, Get, Param, Query, NotFoundException, BadRequestException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Database } from './database';

// Public endpoints expose ONLY approved and published editorial content.
@Controller('articles')
export class ArticlesController {
 constructor(private readonly database: Database){}
 private language(raw?:string){return raw==='en'?'en':'ar'}
 @Get('sitemap')
 async sitemap(){
  const rows=await this.database.db.execute(sql`
    select t.locale,t.slug
    from articles a join article_translations t on t.article_id=a.id
    where a.status='published' and a.review_status='approved'
      and a.published_at<=now(3)
    order by a.published_at desc limit 10000
  `);
  return rows;
 }
 @Get()
 async list(@Query('locale') rawLocale?:string,@Query('limit') rawLimit?:string){
  const locale=this.language(rawLocale);
  const limit=Math.min(60,Math.max(1,Number.parseInt(rawLimit||'20',10)||20));
  return this.database.db.execute(sql`
    select a.id,t.title,t.slug,t.excerpt,t.meta_title,t.meta_description,
      c.slug as category_slug,ct.name as category,a.published_at
    from articles a
    join article_translations t on t.article_id=a.id and t.locale=${locale}
    left join article_categories c on c.id=a.category_id
    left join article_category_translations ct on ct.category_id=c.id and ct.locale=${locale}
    where a.status='published' and a.review_status='approved'
      and a.published_at<=now(3)
    order by a.published_at desc limit ${limit}
  `);
 }
 @Get(':slug')
 async article(@Param('slug') slug:string,@Query('locale') rawLocale?:string){
  if(!/^[a-z0-9-]{1,180}$/.test(slug)) throw new NotFoundException();
  const locale=this.language(rawLocale);
  const [article]=await this.database.db.execute(sql`
    select a.id,t.title,t.slug,t.excerpt,t.meta_title,t.meta_description,t.sections,
      t.direct_answer,a.published_at,a.updated_at,
      c.slug as category_slug,ct.name as category,au.display_name as author_name
    from articles a
    join article_translations t on t.article_id=a.id and t.locale=${locale}
    left join article_categories c on c.id=a.category_id
    left join article_category_translations ct on ct.category_id=c.id and ct.locale=${locale}
    left join article_authors au on au.id=a.author_id
    where t.slug=${slug} and a.status='published' and a.review_status='approved'
      and a.published_at<=now(3)
    limit 1
  `);
  if(!article) throw new NotFoundException('Article not published');
  const [faqs,sources]=await Promise.all([
   this.database.db.execute(sql`select question,answer from article_faqs where article_id=${article.id} and locale=${locale} order by position`),
   this.database.db.execute(sql`select title,url from article_sources where article_id=${article.id} and verified_at is not null order by title`)
  ]);
  return {...article,faqs,sources};
 }
}
