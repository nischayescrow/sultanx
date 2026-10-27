import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import type { RankName } from '@/modules/config/keys/rank.schema';
import { LeaderboardService } from '@/modules/leaderboard/leaderboard.service';
import { ScoringService } from '@/modules/scoring/scoring.service';
import type {
  ScoreResult,
  ScoringWindow,
} from '@/modules/scoring/scoring.types';
import { TICK_HZ } from '@/modules/scoring/scoring.types';
import { UserService } from '@/modules/user/user.service';
import { BOT_PROFILES, botSamples } from './bot-trace';
import { BotAccountRepository } from './repositories/bot-account.repository';

/** A bot account leased for one AI slot. */
export interface LeasedBot {
  slot: number;
  userId: string;
  playerId: string;
  displayName: string;
  seed: number;
  /** Bot profile = the rank it is shown at (Rank Algorithm #30). */
  profile: RankName;
}

/**
 * Permanent bot accounts (P1 T16, Q-1; Game Modes R30/R36, Rank Algorithm
 * #30). Bots are ordinary-looking accounts that fill empty Auto Room slots,
 * are shown at the human Captain's rank, never progress, and drive a
 * server-authored trace: `(seed, profile, ticks)` → samples → the canonical
 * scorer. The pool grows on demand; a lease ends with the match.
 */
@Injectable()
export class BotService {
  private readonly logger = new Logger(BotService.name);

  constructor(
    private readonly repo: BotAccountRepository,
    private readonly scoring: ScoringService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderboards: LeaderboardService,
  ) {}

  /** Leases one distinct bot per slot until `until`, creating accounts when the pool is empty. */
  async leaseForMatch(
    matchId: Types.ObjectId,
    slots: number[],
    profile: RankName,
    until: Date,
  ): Promise<LeasedBot[]> {
    const now = this.clock.now();
    const taken: Types.ObjectId[] = [];
    const out: LeasedBot[] = [];
    for (const slot of slots) {
      const row =
        (await this.repo.leaseOne(matchId, now, until, taken)) ??
        (await this.repo.insertLeased(
          await this.createAccount(),
          matchId,
          until,
        ));
      taken.push(row.userId);
      const user = await this.users.findLeanById(String(row.userId), {
        playerId: 1,
        firstName: 1,
      });
      out.push({
        slot,
        userId: String(row.userId),
        playerId: user?.playerId ?? '',
        displayName: user?.firstName ?? '',
        seed: randomInt(0, 2 ** 31 - 1),
        profile,
      });
    }
    return out;
  }

  async releaseForMatch(matchId: Types.ObjectId): Promise<void> {
    await this.repo.releaseForMatch(matchId, this.clock.now());
  }

  /** Frees these bots now (a start that lost its race or was cancelled). */
  async release(userIds: string[]): Promise<void> {
    if (userIds.length === 0) return;
    await this.repo.releaseUsers(userIds, this.clock.now());
  }

  isBot(userId: string): Promise<boolean> {
    return this.repo.isBot(userId);
  }

  botUserIds(userIds: string[]): Promise<Set<string>> {
    return this.repo.botUserIds(userIds);
  }

  /** The bot's canonical score over `durationS` (same scorer as every player). */
  traceScore(
    seed: number,
    profile: RankName,
    durationS: number,
    windows: ScoringWindow[],
    scoringV?: number,
  ): ScoreResult {
    const ticks = durationS * TICK_HZ;
    return this.scoring.scoreBatches(
      [
        {
          tick_start: 0,
          tick_count: ticks,
          samples: botSamples(seed, BOT_PROFILES[profile], ticks),
        },
      ],
      { version: scoringV, windows },
    );
  }

  /**
   * Cumulative drift points at the end of each second, for the master's HUD
   * (the master renders the bot; the server owns its score, Q-1).
   */
  tracePointsPerSecond(
    seed: number,
    profile: RankName,
    durationS: number,
    scoringV?: number,
  ): number[] {
    const perSecond: ScoringWindow[] = Array.from(
      { length: durationS },
      (_, i) => ({
        window: i + 1,
        start_tick: i * TICK_HZ,
        end_tick: (i + 1) * TICK_HZ,
      }),
    );
    const score = this.traceScore(
      seed,
      profile,
      durationS,
      perSecond,
      scoringV,
    );
    let q = 0;
    return score.windows.map((w) => {
      q += w.points_q;
      return Math.floor(q / 4);
    });
  }

  /**
   * A new bot account: an ordinary player account with a generated name
   * (`Player#` + 7 digits, the G-19 default), off the leaderboards.
   */
  private async createAccount(): Promise<Types.ObjectId> {
    const name = `Player#${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
    const user = await this.users.create({ firstName: name });
    try {
      await this.leaderboards.setEligibleForUser(String(user._id), false);
    } catch (err) {
      this.logger.warn(
        `Bot ${String(user._id)} leaderboard opt-out: ${String(err)}`,
      );
    }
    return new Types.ObjectId(String(user._id));
  }
}
