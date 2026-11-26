import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { UserModule } from '@/modules/user/user.module';
import { AbAdminController } from './ab-admin.controller';
import { AbAdminProxyService } from './ab-admin.service';
import { GameConfigController } from './game-config.controller';
import { GameConfigService } from './game-config.service';
import { LeaderboardSettingsController } from './leaderboard-settings.controller';
import { OverviewController } from './overview.controller';

/** Remote config editor on DriftGame's config admin API (T35). */
@Module({
  imports: [forwardRef(() => UserModule), AuthModule],
  controllers: [
    GameConfigController,
    OverviewController,
    LeaderboardSettingsController,
    AbAdminController,
  ],
  providers: [GameConfigService, AbAdminProxyService],
  exports: [GameConfigService],
})
export class GameConfigModule {}
