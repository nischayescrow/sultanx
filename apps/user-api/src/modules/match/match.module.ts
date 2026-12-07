import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BotModule } from '@/modules/bot/bot.module';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { GamemodeModule } from '@/modules/gamemode/gamemode.module';
import { PlaySessionModule } from '@/modules/play-session/play-session.module';
import { PlayerRankStateModule } from '@/modules/player-rank-state/player-rank-state.module';
import { RankConfigModule } from '@/modules/rank-config/rank-config.module';
import { ScoreConfigModule } from '@/modules/score-config/score-config.module';
import { UserModule } from '@/modules/user/user.module';
import { MatchController } from './match.controller';
import { MatchService } from './match.service';
import { TicketService } from './ticket.service';
import { MatchTicketGuard } from './match-ticket.guard';
import { MatchConfigService } from './match-config.service';
import { MatchRosterService } from './match-roster.service';
import { MatchDeadlineScheduler } from './match-deadline.scheduler';
import { MatchRepository } from './repositories/match.repository';
import { Match, MatchSchema } from './schemas/match.schema';

/** Server-owned match ticket + lifecycle (P1 T13, Handoff D1). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Match.name, schema: MatchSchema }]),
    BotModule,
    ClockModule,
    RemoteConfigModule,
    GamemodeModule,
    PlaySessionModule,
    RankConfigModule,
    ScoreConfigModule,
    forwardRef(() => UserModule),
    forwardRef(() => PlayerRankStateModule),
  ],
  controllers: [MatchController],
  providers: [
    MatchService,
    TicketService,
    MatchTicketGuard,
    MatchConfigService,
    MatchRosterService,
    MatchDeadlineScheduler,
    MatchRepository,
  ],
  exports: [
    MatchService,
    MatchTicketGuard,
    TicketService,
    MatchRepository,
    MatchRosterService,
  ],
})
export class MatchModule {}
