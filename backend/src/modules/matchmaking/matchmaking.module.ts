import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { MatchModule } from '@/modules/match/match.module';
import { PlayerRankStateModule } from '@/modules/player-rank-state/player-rank-state.module';
import { RankConfigModule } from '@/modules/rank-config/rank-config.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { UserModule } from '@/modules/user/user.module';
import { MatchmakingController } from './matchmaking.controller';
import { MatchmakingService } from './matchmaking.service';
import { MatchmakingEntryRepository } from './repositories/matchmaking-entry.repository';
import {
  MatchmakingEntry,
  MatchmakingEntrySchema,
} from './schemas/matchmaking-entry.schema';

/** Auto Room MMR queue + bot fill (G02, Room System R1/R3/R27–R32). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchmakingEntry.name, schema: MatchmakingEntrySchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    MatchModule,
    RankConfigModule,
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => UserModule),
    forwardRef(() => SocketModule),
  ],
  controllers: [MatchmakingController],
  providers: [MatchmakingService, MatchmakingEntryRepository],
  exports: [MatchmakingService],
})
export class MatchmakingModule {}
