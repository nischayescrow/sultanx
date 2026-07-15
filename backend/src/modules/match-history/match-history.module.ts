import { forwardRef, Module } from '@nestjs/common';
import { MatchHistoryService } from './match-history.service';
import { MatchHistoryAdminController } from './match-history-admin.controller';
import { MatchHistoryController } from './match-history.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  MatchHistory,
  MatchHistorySchema,
} from './schemas/match-history.schema';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { UserModule } from '../user/user.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchHistory.name, schema: MatchHistorySchema },
    ]),
    GamemodeModule,
    forwardRef(() => UserModule),
    forwardRef(() => MatchPlayerDataModule),
    RedisModule,
  ],
  controllers: [MatchHistoryController, MatchHistoryAdminController],
  providers: [MatchHistoryService, MatchHistoryRepository],
  exports: [MatchHistoryService],
})
export class MatchHistoryModule {}
