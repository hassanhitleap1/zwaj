export default defineEventHandler(event=>{
 setHeader(event,'content-type','text/plain; charset=utf-8');
 const site=useRuntimeConfig(event).public.siteUrl as string;
 return ['User-agent: *','Allow: /','Disallow: /api/','Disallow: /admin','Disallow: /ar/app','Disallow: /en/app','Sitemap: '+new URL('/sitemap.xml',site).toString(),''].join('\n');
});