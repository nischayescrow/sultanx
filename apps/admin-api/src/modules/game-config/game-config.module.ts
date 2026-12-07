import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { UserModule } from '@/modules/user/user.module';
import { AbAdminController } from './ab-admin.controller';
import { AbAdminProxyService } from './ab-admin.service';
import { DesignChangeController } from './design-change.controller';
import { GameConfigController } from './game-config.controller';
import { GameConfigService } from './game-config.service';
import { LeaderboardSettingsController } from './leaderboard-settings.controller';
import { OverviewController } from './overview.controller';
import { RankedActivationController } from './ranked-activation.controller';
import { WarehouseController } from './warehouse.controller';

/** Remote config editor on DriftGame's config admin API (T35). */
@Module({
  imports: [forwardRef(() => UserModule), AuthModule],
  controllers: [
    GameConfigController,
    OverviewController,
    LeaderboardSettingsController,
    AbAdminController,
    RankedActivationController,
    DesignChangeController,
    WarehouseController,
  ],
  providers: [GameConfigService, AbAdminProxyService],
  exports: [GameConfigService],
})
export class GameConfigModule {}
