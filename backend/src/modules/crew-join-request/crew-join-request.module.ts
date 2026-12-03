import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CrewJoinRequest,
  CrewJoinRequestSchema,
} from './schemas/crew-join-request.schema';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';
import { CrewJoinRequestService } from './crew-join-request.service';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewModule } from '../crew/crew.module';
import { UserModule } from '../user/user.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CrewConfigModule } from '../crew-config/crew-config.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { RecentPlayerModule } from '../recent-player/recent-player.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { SocketModule } from '../socket/socket.module';
import { NotifModule } from '../notif/notif.module';
import { PlayerBlockModule } from '../player-block/player-block.module';
import { AnalyticsModule } from '../analytics/analytics.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewJoinRequest.name, schema: CrewJoinRequestSchema },
    ]),
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewModule),
    forwardRef(() => UserModule),
    forwardRef(() => GameSettingModule),
    CrewConfigModule,
    forwardRef(() => FriendReqModule),
    forwardRef(() => RecentPlayerModule),
    forwardRef(() => RedisModule),
    LocalizationModule,
    forwardRef(() => SocketModule),
    forwardRef(() => NotifModule), // BF25 NT-025
    PlayerBlockModule, // no invites across a block (Chat System #16)
    forwardRef(() => AnalyticsModule), // EV-025 crew_join from the server
  ],
  providers: [CrewJoinRequestService, CrewJoinRequestRepository],
  exports: [CrewJoinRequestService],
})
export class CrewJoinRequestModule {}
