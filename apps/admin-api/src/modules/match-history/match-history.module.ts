import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { RedisModule } from '../redis/redis.module';
import { MatchHistoryController } from './match-history.controller';
import { MatchHistoryService } from './match-history.service';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import {
  MatchHistory,
  MatchHistorySchema,
} from './schemas/match-history.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchHistory.name, schema: MatchHistorySchema },
    ]),
    forwardRef(() => GamemodeModule),
    RedisModule,
  ],
  controllers: [MatchHistoryController],
  providers: [MatchHistoryService, MatchHistoryRepository],
  exports: [MatchHistoryService],
})
export class MatchHistoryModule {}
