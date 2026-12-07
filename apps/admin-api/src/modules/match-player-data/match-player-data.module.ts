import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '../user/user.module';
import {
  MatchPlayerData,
  MatchPlayerDataSchema,
} from './schemas/match-players-data.schema';
import { MatchPlayerDataController } from './match-player-data.controller';
import { MatchPlayerDataService } from './match-player-data.service';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchHistoryModule } from '../match-history/match-history.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchPlayerData.name, schema: MatchPlayerDataSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => MatchHistoryModule),
    RedisModule,
  ],
  controllers: [MatchPlayerDataController],
  providers: [MatchPlayerDataService, MatchPlayerDataRepository],
  exports: [MatchPlayerDataService],
})
export class MatchPlayerDataModule {}
