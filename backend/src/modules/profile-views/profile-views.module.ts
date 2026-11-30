import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '@/modules/account-purge/account-purge.module';
import { AccountPurgeRegistry } from '@/modules/account-purge/account-purge.registry';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { FriendsModule } from '@/modules/friend-req/friends.module';
import { PlayerBlockModule } from '@/modules/player-block/player-block.module';
import { ProfileViewsController } from './profile-views.controller';
import { ProfileViewsRepository } from './profile-views.repository';
import { ProfileViewsService } from './profile-views.service';
import { ProfileView, ProfileViewSchema } from './schemas/profile-view.schema';

/**
 * BF24 · Profile insights (SOC-05). A leaf module: it reads users, settings
 * and VIP subscriptions through read-only views and nothing imports it back.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ProfileView.name, schema: ProfileViewSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    PlayerBlockModule,
    AccountPurgeModule,
    forwardRef(() => FriendsModule),
  ],
  controllers: [ProfileViewsController],
  providers: [ProfileViewsService, ProfileViewsRepository],
})
export class ProfileViewsModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly views: ProfileViewsService,
  ) {}

  /** Account deletion: views of and by this Captain. */
  onModuleInit() {
    this.purge.register('profile-views', ({ userId }) =>
      this.views.deleteByUserId(userId),
    );
  }
}
