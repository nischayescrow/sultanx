import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { UserService } from '@/modules/user/user.service';
import { PlayerRankStateService } from '@/modules/player-rank-state/player-rank-state.service';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import type { RankName } from '@/modules/config/keys/rank.schema';
import { DEFAULT_AI_PROFILE } from './match.constants';
import type { BotPlateView, RankRef, RosterEntry } from './types/match.types';
import type { LeasedBot } from '@/modules/bot/bot.service';

const RANK_NAME: Readonly<Record<PlayerRankNo, RankName>> = {
  [PlayerRankNo.SALIK]: 'salik',
  [PlayerRankNo.SAQR]: 'saqr',
  [PlayerRankNo.FURSAN]: 'fursan',
  [PlayerRankNo.AMEER]: 'ameer',
  [PlayerRankNo.MALIK]: 'malik',
  [PlayerRankNo.SULTAN_X]: 'sultan_x',
};

/** Contract `RankRef` from the stored rank number and sub-tier (0 = none). */
export function rankRefOf(rank: PlayerRankNo, subTier: number): RankRef {
  return {
    rank: RANK_NAME[rank] ?? 'salik',
    sub_tier: subTier >= 1 && subTier <= 3 ? subTier : null,
  };
}

/** Roster rows locked at start: public player id, name and current rank. */
@Injectable()
export class MatchRosterService {
  private readonly logger = new Logger(MatchRosterService.name);

  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => PlayerRankStateService))
    private readonly rankStates: PlayerRankStateService,
  ) {}

  async human(userId: string, slot: number): Promise<RosterEntry> {
    const user = await this.users.findLeanById(userId, {
      playerId: 1,
      firstName: 1,
      rank: 1,
    });
    let rank = rankRefOf(user?.rank ?? PlayerRankNo.SALIK, 0);
    try {
      const state = await this.rankStates.findByUserAndSeason(userId);
      if (state) rank = rankRefOf(state.rank, state.subTier);
    } catch (err) {
      // No active season yet: fall back to the profile rank.
      this.logger.warn(`Roster rank for ${userId}: ${String(err)}`);
    }
    return {
      slot,
      player_id: user?.playerId ?? '',
      display_name: user?.firstName ?? '',
      rank,
    };
  }

  /**
   * AI slot with a leased bot account (T16): it looks like any player (name,
   * player id, the human's rank, Rank Algorithm #30); `ai` tells only the
   * master to simulate it, with the seed of the server's trace.
   */
  bot(
    bot: Pick<
      LeasedBot,
      'slot' | 'playerId' | 'displayName' | 'seed' | 'profile'
    > & { plate?: BotPlateView },
    rank: RankRef,
  ): RosterEntry {
    return {
      slot: bot.slot,
      player_id: bot.playerId,
      display_name: bot.displayName,
      rank,
      ai: { seed: bot.seed, profile: bot.profile },
      ...(bot.plate ? { plate: bot.plate } : {}),
    };
  }

  /**
   * AI slot simulated by the master client. Name, player id and rank come
   * from the bot pool in T16 (bots look like players, H-D2); until then the
   * rank is the master's (G-18: same rank as the human).
   */
  ai(slot: number, rank: RankRef): RosterEntry {
    return {
      slot,
      player_id: '',
      display_name: '',
      rank,
      ai: { seed: randomInt(0, 2 ** 31 - 1), profile: DEFAULT_AI_PROFILE },
    };
  }
}
