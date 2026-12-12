import {getQuery} from 'h3';
export default defineEventHandler(async event=>{
  const q=getQuery(event);const config=useRuntimeConfig(event);
  const url=new URL('/api/v1/articles',config.public.apiUrl as string);
  url.searchParams.set('locale',q.locale==='en'?'en':'ar');
  url.searchParams.set('limit',String(Math.min(60,Math.max(1,Number(q.limit)||20))));
  try{return await $fetch(url.toString());}catch(error){throw createError({statusCode:503,statusMessage:'Articles temporarily unavailable'});}
});