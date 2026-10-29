import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { FriendReqModule } from '@/modules/friend-req/friend-req.module';
import { FriendsModule } from '@/modules/friend-req/friends.module';
import { GamemodeModule } from '@/modules/gamemode/gamemode.module';
import { MatchModule } from '@/modules/match/match.module';
import { PlayerBlockModule } from '@/modules/player-block/player-block.module';
import { RecentPlayerModule } from '@/modules/recent-player/recent-player.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { UserModule } from '@/modules/user/user.module';
import { CustomRoomController } from './custom-room.controller';
import { CustomRoomService } from './custom-room.service';
import { CustomRoomSweepJob } from './custom-room-sweep.job';
import { CustomRoomRepository } from './repositories/custom-room.repository';
import { CustomRoom, CustomRoomSchema } from './schemas/custom-room.schema';

/** Custom Rooms (G05, Room System R2/R4–R26/R33, Friend R30/R31). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CustomRoom.name, schema: CustomRoomSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => MatchModule),
    forwardRef(() => FriendsModule),
    forwardRef(() => FriendReqModule),
    forwardRef(() => RecentPlayerModule),
    PlayerBlockModule,
    forwardRef(() => UserModule),
    forwardRef(() => GamemodeModule),
    forwardRef(() => SocketModule),
  ],
  controllers: [CustomRoomController],
  providers: [CustomRoomService, CustomRoomRepository, CustomRoomSweepJob],
  exports: [CustomRoomService],
})
export class CustomRoomModule {}
