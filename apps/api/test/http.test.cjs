const {test}=require('node:test');
const assert=require('node:assert/strict');
const {NestFactory}=require('@nestjs/core');
const {FastifyAdapter}=require('@nestjs/platform-fastify');
const {AppModule}=require('../dist/app.module');

test('Fastify HTTP liveness and bearer JWT enforcement',async()=>{
  process.env.SUPABASE_URL='http://127.0.0.1:54321';
  process.env.SUPABASE_PUBLISHABLE_KEY='local-test-public-placeholder';
  process.env.DATABASE_URL='postgresql://test:test@127.0.0.1:54322/test';
  const adapter=new FastifyAdapter();
  const app=await NestFactory.create(AppModule,adapter,{logger:false});
  app.setGlobalPrefix('api/v1');
  await app.init();await adapter.getInstance().ready();
  try{
    const health=await adapter.getInstance().inject({method:'GET',url:'/api/v1/health'});
    assert.equal(health.statusCode,200);assert.equal(health.json().status,'ok');
    const protectedRoute=await adapter.getInstance().inject({method:'GET',url:'/api/v1/chat/conversations'});
    assert.equal(protectedRoute.statusCode,401);
    const admin=await adapter.getInstance().inject({method:'GET',url:'/api/v1/admin/dashboard'});
    assert.equal(admin.statusCode,401);
  }finally{await app.close();}
});
