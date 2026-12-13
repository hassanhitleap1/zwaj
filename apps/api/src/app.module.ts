import { Module, Controller, Get } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { Database } from './database';
import { AuthGuard } from './common';
import { ProfileController } from './profiles';
import { DiscoveryController } from './discovery';
import { ChatController } from './chat';
import { SubscriptionController } from './subscriptions';
import { TrustController } from './trust';
import { AdminController } from './admin';
import { ArticlesController } from './articles';
import { NotificationSettingsController } from './notification-settings';
import { CoinsController } from './coins';
import { PaymentsController } from './payments';
import { AdminPaymentsController } from './admin-payments';
import { PaymentGateway } from './payment-gateway';
import { EngagementController, AdminEngagementController } from './engagement';
import { PhotosController } from './photos';
import { AdminUsersController } from './admin-users';
import { GiftsController, EarningsController, AdminGiftsController } from './gifts';
@Controller('health')
class HealthController {
  @Get() health(){return {status:'ok',service:'zwaj-api'};}
}
@Module({
  imports:[ThrottlerModule.forRoot([{ttl:60_000,limit:120}])],
  controllers:[HealthController,ProfileController,DiscoveryController,ChatController,SubscriptionController,TrustController,AdminController,ArticlesController,NotificationSettingsController,CoinsController,PaymentsController,AdminPaymentsController,EngagementController,AdminEngagementController,GiftsController,EarningsController,AdminGiftsController,PhotosController,AdminUsersController],
  providers:[Database,AuthGuard,PaymentGateway,{provide:APP_GUARD,useClass:ThrottlerGuard}]
})
export class AppModule {}
