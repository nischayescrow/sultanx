import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '@/modules/account-purge/account-purge.module';
import { AccountPurgeRegistry } from '@/modules/account-purge/account-purge.registry';
import { AchievementProgressModule } from '@/modules/achievement-progress/achievement-progress.module';
import { AnalyticsModule } from '@/modules/analytics/analytics.module';
import { AssetDataModule } from '@/modules/assetData/assetData.module';
import { AntiCheatModule } from '@/modules/anti-cheat/anti-cheat.module';
import { BotModule } from '@/modules/bot/bot.module';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { CrewModule } from '@/modules/crew/crew.module';
import { CrewSeasonScoreModule } from '@/modules/crew-season-score/crew-season-score.module';
import { GamemodeModule } from '@/modules/gamemode/gamemode.module';
import { InboxModule } from '@/modules/inbox/inbox.module';
import { LeaderboardModule } from '@/modules/leaderboard/leaderboard.module';
import { LxpBoostModule } from '@/modules/lxp-boost/lxp-boost.module';
import { MatchModule } from '@/modules/match/match.module';
import { MatchHistoryModule } from '@/modules/match-history/match-history.module';
import { MatchPlayerDataModule } from '@/modules/match-player-data/match-player-data.module';
import { MissionModule } from '@/modules/mission/mission.module';
import { PlayerRankStateModule } from '@/modules/player-rank-state/player-rank-state.module';
import { RankConfigModule } from '@/modules/rank-config/rank-config.module';
import { RecentPlayerModule } from '@/modules/recent-player/recent-player.module';
import { RewardGrantModule } from '@/modules/reward-grant/reward-grant.module';
import { ScoreConfigModule } from '@/modules/score-config/score-config.module';
import { ScoringModule } from '@/modules/scoring/scoring.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { TelemetryModule } from '@/modules/telemetry/telemetry.module';
import { UserModule } from '@/modules/user/user.module';
import { WalletModule } from '@/modules/wallet/wallet.module';
import { ClubService } from './club/club.service';
import { MatchCorrectionService } from './match-correction.service';
import { MatchCutService } from './match-cut.service';
import { MatchIdentityReader } from './match-identity';
import { MatchSettleController } from './match-settle.controller';
import { MatchReversalService } from './match-reversal.service';
import { MatchSettleScheduler } from './match-settle.scheduler';
import { MatchSettleService } from './match-settle.service';
import { ClubSlotRepository } from './repositories/club-slot.repository';
import { MatchIdentityRepository } from './repositories/match-identity.repository';
import { TrainingBestRepository } from './repositories/training-best.repository';
import { ClubSlot, ClubSlotSchema } from './schemas/club-slot.schema';
import {
  TrainingBest,
  TrainingBestSchema,
} from './schemas/training-best.schema';
import { LiveEventsModule } from '../live-events/live-events.module';

/**
 * G01 match core (P1 T16–T24, T29–T31): server settlement, live Elimination
 * cuts, bot traces and Training LXP; Drift Club rooms (G04); taking a voided
 * match back (BF69) and correcting the other Captain (BF73). It sits on top of every progression module; only the
 * anti-cheat review (AntiCheatAdminModule) imports it.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TrainingBest.name, schema: TrainingBestSchema },
      { name: ClubSlot.name, schema: ClubSlotSchema },
    ]),
    ClockModule,
    ScoringModule,
    AnalyticsModule,
    AssetDataModule,
    RemoteConfigModule,
    GamemodeModule,
    ScoreConfigModule,
    RankConfigModule,
    BotModule,
    MatchModule,
    TelemetryModule,
    AntiCheatModule,
    forwardRef(() => WalletModule),
    forwardRef(() => LxpBoostModule),
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => MissionModule),
    forwardRef(() => AchievementProgressModule),
    forwardRef(() => RewardGrantModule),
    forwardRef(() => RecentPlayerModule),
    forwardRef(() => LeaderboardModule),
    forwardRef(() => CrewSeasonScoreModule),
    forwardRef(() => CrewModule),
    forwardRef(() => UserModule),
    forwardRef(() => MatchHistoryModule),
    forwardRef(() => MatchPlayerDataModule),
    forwardRef(() => SocketModule),
    forwardRef(() => LiveEventsModule),
    AccountPurgeModule,
    InboxModule,
  ],
  controllers: [MatchSettleController],
  providers: [
    MatchSettleService,
    MatchReversalService,
    MatchCorrectionService,
    MatchSettleScheduler,
    MatchCutService,
    TrainingBestRepository,
    ClubService,
    ClubSlotRepository,
    MatchIdentityRepository,
    MatchIdentityReader,
  ],
  exports: [MatchSettleService, MatchReversalService, MatchCorrectionService],
})
export class MatchSettleModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly matchSettleService: MatchSettleService,
  ) {}

  onModuleInit() {
    this.purge.register('training-bests', ({ userId }) =>
      this.matchSettleService.deleteTrainingBestsByUserId(userId),
    );
  }
}
