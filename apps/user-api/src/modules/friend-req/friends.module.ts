import { forwardRef, Module } from '@nestjs/common';
import { FriendReqModule } from './friend-req.module';
import { FriendsController } from './friends.controller';
import { FriendsService } from './friends.service';
import { FriendCardService } from './friend-card.service';
import { UserModule } from '../user/user.module';
import { PlayerBlockModule } from '../player-block/player-block.module';
import { RecentPlayerModule } from '../recent-player/recent-player.module';
import { SocketModule } from '../socket/socket.module';
import { RedisModule } from '../redis/redis.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { ClockModule } from '../clock/clock.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewModule } from '../crew/crew.module';
import { PlayerRankStateModule } from '../player-rank-state/player-rank-state.module';
import { NotifModule } from '../notif/notif.module';

/**
 * M10 Friends suite (SOC-09, SET-13): `/friends` REST and the rules the
 * legacy `friend:*` socket handlers in `FriendReqService` delegate to.
 * Kept apart from `FriendReqModule`, which sits low in the module graph.
 */
@Module({
  imports: [
    forwardRef(() => FriendReqModule),
    forwardRef(() => UserModule),
    PlayerBlockModule,
    forwardRef(() => RecentPlayerModule),
    forwardRef(() => SocketModule),
    forwardRef(() => RedisModule),
    forwardRef(() => GamemodeModule),
    LocalizationModule,
    forwardRef(() => GameSettingModule),
    ClockModule,
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewModule),
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => NotifModule), // BF25 NT-025
  ],
  controllers: [FriendsController],
  providers: [FriendsService, FriendCardService],
  exports: [FriendsService, FriendCardService],
})
export class FriendsModule {}
