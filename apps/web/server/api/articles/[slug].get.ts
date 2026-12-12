import {getQuery} from 'h3';
export default defineEventHandler(async event=>{
 const config=useRuntimeConfig(event),locale=getQuery(event).locale==='en'?'en':'ar';
 const slug=getRouterParam(event,'slug')||'';
 if(!/^[a-z0-9-]{1,180}$/.test(slug)) throw createError({statusCode:404});
 try{return await $fetch(new URL('/api/v1/articles/'+encodeURIComponent(slug)+'?locale='+locale,config.public.apiUrl as string).toString());}
 catch{throw createError({statusCode:404,statusMessage:'Article not found'});}
});