import { forwardRef, Module } from '@nestjs/common';
import { GamemodeModule } from '@/modules/gamemode/gamemode.module';
import { MatchModule } from '@/modules/match/match.module';
import { MatchPlayerDataModule } from '@/modules/match-player-data/match-player-data.module';
import { TelemetryModule } from '@/modules/telemetry/telemetry.module';
import { ReplayController } from './replay.controller';
import { ReplayService } from './replay.service';

/** Replay of your own matches from stored telemetry (G08, Replay #1–5). */
@Module({
  imports: [
    TelemetryModule,
    GamemodeModule,
    forwardRef(() => MatchModule),
    forwardRef(() => MatchPlayerDataModule),
  ],
  controllers: [ReplayController],
  providers: [ReplayService],
})
export class ReplayModule {}
