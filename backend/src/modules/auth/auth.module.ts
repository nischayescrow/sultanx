import { forwardRef, Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from '../user/user.module';
import { TokenService } from './token.service';
import { PlayerlevelModule } from '../playerlevel/playerlevel.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { RedisModule } from '../redis/redis.module';
import { SocketModule } from '../socket/socket.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { LocalizationModule } from '../localization/localization.module';
import { SupportModule } from '../support/support.module';
import { RemoteConfigModule } from '../config/config.module';

@Module({
  imports: [
    UserModule,
    forwardRef(() => PlayerlevelModule),
    DeleteAccReqModule,
    PlayerRankModule,
    RedisModule,
    forwardRef(() => SocketModule),
    UserAuthProviderModule,
    GameSettingModule,
    forwardRef(() => DailyRewardModule),
    forwardRef(() => PlayerInventoryModule),
    LocalizationModule,
    // M13: a refused sign-in carries the APP-12 suspension data.
    forwardRef(() => SupportModule),
    // Chat System #9: the sign-up name is checked against `chat_filter`.
    RemoteConfigModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, TokenService],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
