import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
async function bootstrap(){
  const app=await NestFactory.create<NestFastifyApplication>(AppModule,new FastifyAdapter({bodyLimit: 128*1024}),{rawBody:true}); // raw body: Stripe webhook signatures
  const allowed=(process.env.CORS_ORIGINS??'').split(',').map(v=>v.trim()).filter(Boolean);
  if(allowed.length) app.enableCors({origin:allowed,methods:['GET','POST','PUT','PATCH','DELETE','OPTIONS']});
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT??3000),process.env.HOST??'0.0.0.0');
}
bootstrap().catch(error=>{console.error('Startup failed:',error.message);process.exitCode=1;});
