import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MatchHistoryService } from './match-history.service';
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
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchHistory.name, schema: MatchHistorySchema },
    ]),
    GamemodeModule,
    forwardRef(() => UserModule),
    forwardRef(() => MatchPlayerDataModule),
    RedisModule,
    LocalizationModule,
    GameSettingModule,
    AccountPurgeModule,
  ],
  controllers: [MatchHistoryController],
  providers: [MatchHistoryService, MatchHistoryRepository],
  exports: [MatchHistoryService],
})
export class MatchHistoryModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly matchHistoryService: MatchHistoryService,
  ) {}

  onModuleInit() {
    // Legal Rule 3: Match History rows stay as "Deleted Captain".
    this.purge.register('match-history', async ({ userId, playerId }) => {
      const pid = await playerId();
      return this.matchHistoryService.anonymiseCaptain(
        pid ? [userId, pid] : [userId],
      );
    });
  }
}
