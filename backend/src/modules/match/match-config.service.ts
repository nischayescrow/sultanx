import { Injectable, Logger } from '@nestjs/common';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { LobbyConfig } from '@/modules/config/keys/lobby.schema';
import { GamemodeService } from '@/modules/gamemode/gamemode.service';
import { ScoreConfigService } from '@/modules/score-config/score-config.service';
import { RankConfigService } from '@/modules/rank-config/rank-config.service';
import { PHYSICS_VERSION } from './match.constants';
import type { MatchMode, PinnedMatchConfig } from './types/match.types';

/**
 * Pins the config a match plays under at its first ticket (P1 T13):
 * remote-config snapshot (scoring, lobby, rank keys …), the active reward
 * rules row of the mode and the active rank config. Version 0 = the
 * built-in defaults (no stored row).
 */
@Injectable()
export class MatchConfigService {
  private readonly logger = new Logger(MatchConfigService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly gamemodes: GamemodeService,
    private readonly scoreConfig: ScoreConfigService,
    private readonly rankConfig: RankConfigService,
  ) {}

  async pin(
    mode: MatchMode,
  ): Promise<{ pinned: PinnedMatchConfig; lobby: LobbyConfig }> {
    const snapshot = await this.config.snapshot();
    const [scoring, lobby, rewardsV, rankV] = await Promise.all([
      this.config.resolve(snapshot.snapshot_id, 'scoring'),
      this.config.resolve(snapshot.snapshot_id, 'lobby'),
      this.rewardsVersion(mode),
      this.rankVersion(),
    ]);
    return {
      pinned: {
        snapshot_id: snapshot.snapshot_id,
        scoring_v: scoring.v,
        rewards_v: rewardsV,
        rank_v: rankV,
        physics_v: PHYSICS_VERSION,
      },
      lobby,
    };
  }

  private async rewardsVersion(mode: MatchMode): Promise<number> {
    try {
      const gameMode = await this.gamemodes.findByCode(mode);
      return (await this.scoreConfig.getActive(String(gameMode._id))).version;
    } catch (err) {
      this.logger.warn(`No reward rules row for ${mode}: ${String(err)}`);
      return 0;
    }
  }

  private async rankVersion(): Promise<number> {
    try {
      return (await this.rankConfig.getActive()).version ?? 0;
    } catch (err) {
      this.logger.warn(`No active rank config: ${String(err)}`);
      return 0;
    }
  }
}
