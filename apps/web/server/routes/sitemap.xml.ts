export default defineEventHandler(async event=>{
 const config=useRuntimeConfig(event),site=String(config.public.siteUrl).replace(/\/$/,'');
 const routePages=['','about','how-it-works','features','plans','safety','blog','editorial-policy','faq','download'];
 const urls:string[]=routePages.flatMap(page=>['ar','en'].map(locale=>'/' + locale + (page?'/'+page:'')));
 try{
 const articles=await $fetch<any[]>(new URL('/api/v1/articles/sitemap',config.public.apiUrl as string).toString());
 for(const article of articles){if(article.locale==='ar'||article.locale==='en') urls.push('/'+article.locale+'/blog/'+encodeURIComponent(article.slug));}
 }catch{ /* Static pages remain crawlable when API is offline. */ }
 const xmlEscape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 setHeader(event,'content-type','application/xml; charset=utf-8');
 return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(path=>'<url><loc>'+xmlEscape(site+path)+'</loc></url>').join('')+'</urlset>';
});