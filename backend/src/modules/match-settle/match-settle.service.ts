import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AchievementProgressService } from '@/modules/achievement-progress/achievement-progress.service';
import { ServerAnalyticsService } from '@/modules/analytics/server-analytics.service';
import {
  AntiCheatValidationService,
  type MatchValidation,
} from '@/modules/anti-cheat/validation.service';
import { Verdict } from '@/modules/anti-cheat/rules/types';
import { BotService } from '@/modules/bot/bot.service';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { RankName } from '@/modules/config/keys/rank.schema';
import { CrewService } from '@/modules/crew/crew.service';
import { CrewSeasonScoreService } from '@/modules/crew-season-score/crew-season-score.service';
import { GamemodeService } from '@/modules/gamemode/gamemode.service';
import {
  GameModeCode,
  legacyIdentitiesForCode,
} from '@/modules/gamemode/types/game-mode-code';
import { LeaderboardService } from '@/modules/leaderboard/leaderboard.service';
import { LxpBoostService } from '@/modules/lxp-boost/lxp-boost.service';
import { MatchService } from '@/modules/match/match.service';
import { rankRefOf } from '@/modules/match/match-roster.service';
import {
  MatchRepository,
  type MatchRow,
} from '@/modules/match/repositories/match.repository';
import type { MatchParticipant } from '@/modules/match/schemas/match.schema';
import {
  MatchStatus,
  type MatchResultView,
  type ParticipantSettlement,
  type RxpBlockView,
  type RxpLineId,
} from '@/modules/match/types/match.types';
import { MatchHistoryService } from '@/modules/match-history/match-history.service';
import { MatchPlayerDataService } from '@/modules/match-player-data/match-player-data.service';
import {
  DoNotFinishReason,
  RoomType,
} from '@/modules/match-player-data/schemas/match-players-data.schema';
import { MissionEvaluatorService } from '@/modules/mission/mission-evaluator.service';
import { resolveMissionModeFromMatch } from '@/modules/mission/types/mission.type';
import { LiveEventsService } from '@/modules/live-events/live-events.service';
import { RankProgressionEventType } from '@/modules/player-rank-state/rank-progression.engine';
import { effectiveBoardRankXpDelta } from '@/modules/player-rank-state/rank-progression.engine';
import type { RankLadderSnapshot } from '@/modules/player-rank-state/rank-progression.engine';
import { PlayerRankStateService } from '@/modules/player-rank-state/player-rank-state.service';
import { RankStateChangedError } from '@/modules/player-rank-state/repositories/player-rank-state.repository';
import { RankProgressionService } from '@/modules/player-rank-state/rank-progression.service';
import { RankConfigService } from '@/modules/rank-config/rank-config.service';
import { RankXpCalculatorService } from '@/modules/rank-config/rank-xp-calculator.service';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
  type RankXpCalcResult,
} from '@/modules/rank-config/types/rank-xp.types';
import { RecentPlayerService } from '@/modules/recent-player/recent-player.service';
import { RedisService } from '@/modules/redis/redis.service';
import { AchievementRewardService } from '@/modules/reward-grant/achievement-reward.service';
import { ScoreConfigService } from '@/modules/score-config/score-config.service';
import {
  ExpLineId,
  type RewardRulesV2,
} from '@/modules/score-config/types/reward-rules.types';
import { TICK_MS } from '@/modules/scoring/scoring.types';
import { SocketService } from '@/modules/socket/socket.service';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import { LedgerAsset, WalletSource } from '@/modules/wallet/types/wallet.type';
import { WalletService } from '@/modules/wallet/wallet.service';
import {
  duelExp,
  eliminationExp,
  type ExpBreakdown,
  matchRc,
  type MatchRcBreakdown,
  trainingLxp,
} from './match-exp.calculator';
import { MatchSettleScheduler } from './match-settle.scheduler';
import {
  achievementRows,
  bpxpOfMissions,
  emptyProgress,
  levelSnap,
  levelsReached,
  rankRewardOf,
} from './match-progress';
import { RewardGrantService } from '@/modules/reward-grant/reward-grant.service';
import { RewardGrantItemStatus } from '@/modules/reward-grant/schemas/reward-grant.schema';
import { levelUpKey } from '@/modules/reward-grant/level-reward.service';
import {
  rankItemKey,
  rankPromotionKey,
} from '@/modules/reward-grant/rank-reward.service';
import type {
  LevelSnapView,
  MatchProgressView,
} from '@/modules/match/types/match.types';
import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';
import { ClubService } from './club/club.service';
import { TrainingBestRepository } from './repositories/training-best.repository';
import {
  MatchIdentityReader,
  NO_IDENTITY,
  StandingIdentity,
} from './match-identity';
import { blankArtView, starterArt } from '../config/keys/starter.schema';
import type { BlankArtView } from '../config/keys/starter.schema';
import {
  endedInsideRejoinWindow,
  planMatch,
  type MatchPlan,
  type ParticipantPlan,
  type SlotScore,
} from './settle-plan';

/** A `settling` claim older than this is retried (P1 T22: 2 min). */
export const SETTLE_STALE_MS = 2 * 60_000;
/** Recovery sweep cadence and batch. */
const SWEEP_EVERY_MS = 60_000;
const SWEEP_BATCH = 50;
const SWEEP_LOCK = 'lock:match-settle-sweep';
/**
 * M28 R2: settle attempts (job retries, sweep retries and stale claims all
 * count) after which the sweep stops retrying a match and logs it. With the
 * job's 5 tries and the backoff below that is about 4 h of retries.
 */
export const MAX_SETTLE_ATTEMPTS = 10;
/** Longest wait the sweep keeps between retries of a failing match. */
export const SETTLE_RETRY_MAX_MS = 60 * 60_000;

/**
 * How long the sweep waits after the `attempts`-th failed attempt: 1 min,
 * doubling, at most SETTLE_RETRY_MAX_MS. The job's own retries (2-16 s) do
 * not wait, so a one-off error still settles at once.
 */
export function settleRetryDelayMs(attempts: number): number {
  return Math.min(
    SWEEP_EVERY_MS * 2 ** Math.max(0, attempts - 1),
    SETTLE_RETRY_MAX_MS,
  );
}
const CAS_ATTEMPTS = 8;
/** BF69: tries to write a match's RXP while a voided match is taken back. */
const RANK_ATTEMPTS = 3;
/** Training LXP cap counter (TR-R9; base units per Riyadh day). */
export const TRAINING_LXP_CAP_KEY = 'training_lxp';

export const RANK_NO: Readonly<Record<RankName, PlayerRankNo>> = {
  salik: PlayerRankNo.SALIK,
  saqr: PlayerRankNo.SAQR,
  fursan: PlayerRankNo.FURSAN,
  ameer: PlayerRankNo.AMEER,
  malik: PlayerRankNo.MALIK,
  sultan_x: PlayerRankNo.SULTAN_X,
};

/** Fan-out steps, each done at most once per participant. */
export const STEP = {
  RANK: 'rank',
  MISSIONS: 'missions',
  ACHIEVEMENTS: 'achievements',
  HISTORY: 'history',
  RECENT: 'recent_players',
  COMPLETED: 'completed_count',
  CREW_EXP: 'crew_exp',
  ANALYTICS: 'analytics',
  NOTIFY: 'notify',
} as const;

/** Idempotency key of a match grant (P1 T22): `m:{matchId}:{userId}:{asset}`. */
export function matchGrantKey(
  matchId: string,
  userId: string,
  asset: LedgerAsset,
): string {
  return `m:${matchId}:${userId}:${asset}`;
}

/** What a late correction of the match adds (BF73): once, next to the grant. */
export function correctionGrantKey(
  matchId: string,
  userId: string,
  asset: LedgerAsset,
): string {
  return `${matchGrantKey(matchId, userId, asset)}:corrected`;
}

interface SettleContext {
  match: MatchRow;
  validation: MatchValidation;
  plan: MatchPlan;
  rules: RewardRulesV2 | null;
  basePayRc: number;
  gameModeId: string | null;
  legacyIdentity: string | null;
  /** Captain Level per roster slot at settle (G06 result cards). */
  levels: Map<number, number>;
  /** Equipped photo, frames, title and car per roster slot at settle (G06 result cards). */
  identities: Map<number, StandingIdentity>;
  /** BF11: the placeholder an empty photo / photo frame shows (config `starter`). */
  blankArt: BlankArtView;
}

type ResultBody = ParticipantSettlement['result'];

/**
 * Server settlement (P1 T22, Handoff D1/D4; G01). For each ended match:
 * validate (T15) → score (T04, bot traces T16) → outcome (draw H-#9, cuts
 * T19) → EXP (T17/T18) → RC + LXP through the ledger (idempotent keys) →
 * RXP through the rank engine → missions, achievements, history, recent
 * players, analytics, socket. Per participant `settling → settled | held |
 * voided`; each fan-out step runs at most once, so a retry never pays twice.
 * The client never sends a result: everything here is computed from
 * telemetry and server state.
 */
@Injectable()
export class MatchSettleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MatchSettleService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    private readonly repo: MatchRepository,
    private readonly matches: MatchService,
    private readonly scheduler: MatchSettleScheduler,
    private readonly validation: AntiCheatValidationService,
    private readonly bots: BotService,
    private readonly scoreConfig: ScoreConfigService,
    private readonly gamemodes: GamemodeService,
    private readonly config: RemoteConfigService,
    private readonly wallet: WalletService,
    private readonly lxpBoosts: LxpBoostService,
    private readonly rankConfig: RankConfigService,
    private readonly rankXp: RankXpCalculatorService,
    private readonly rankStates: PlayerRankStateService,
    private readonly rankProgression: RankProgressionService,
    private readonly missions: MissionEvaluatorService,
    private readonly achievementProgress: AchievementProgressService,
    private readonly achievementRewards: AchievementRewardService,
    private readonly grants: RewardGrantService,
    private readonly recentPlayers: RecentPlayerService,
    private readonly leaderboards: LeaderboardService,
    private readonly crewScores: CrewSeasonScoreService,
    @Inject(forwardRef(() => CrewService))
    private readonly crew: CrewService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly history: MatchHistoryService,
    private readonly playerData: MatchPlayerDataService,
    private readonly socket: SocketService,
    private readonly analytics: ServerAnalyticsService,
    private readonly trainingBests: TrainingBestRepository,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
    private readonly club: ClubService,
    @Inject(forwardRef(() => LiveEventsService))
    private readonly liveEvents: LiveEventsService,
    private readonly identityReader: MatchIdentityReader,
  ) {}

  onModuleInit(): void {
    this.matches.setEndedHandler((id) => this.scheduler.enqueue(id));
    this.matches.setParticipantLeftHandler((id, ticketId) =>
      this.settleClubParticipant(id, ticketId),
    );
    this.scheduler.setHandler((id) => this.settleMatch(id));
    if (process.env.NODE_ENV !== 'test') {
      this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
      this.sweepTimer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  /**
   * Recovery sweep (T22): ended matches whose job was lost and matches stuck
   * in `scoring` (> 2 min). One replica runs it at a time.
   */
  async sweep(): Promise<number> {
    const token = randomUUID();
    if (!(await this.redis.tryLock(SWEEP_LOCK, token, SWEEP_EVERY_MS))) {
      return 0;
    }
    try {
      const now = this.clock.now();
      const staleBefore = new Date(now.getTime() - SETTLE_STALE_MS);
      const rows = await this.repo.findUnsettled(
        staleBefore,
        now,
        MAX_SETTLE_ATTEMPTS,
        SWEEP_BATCH,
      );
      for (const row of rows) {
        try {
          await this.settleMatch(String(row._id));
        } catch (err) {
          this.logger.error(`sweep settle ${String(row._id)}: ${String(err)}`);
        }
      }
      return rows.length;
    } finally {
      await this.redis.unlock(SWEEP_LOCK, token);
    }
  }

  /** Settles every participant of an ended match. Safe to call any number of times. */
  async settleMatch(matchId: string): Promise<void> {
    const match = await this.claimMatch(matchId);
    if (!match) return;
    try {
      const ctx = await this.context(match);
      for (const plan of ctx.plan.participants) {
        const p = match.participants.find((x) => x.ticketId === plan.ticketId)!;
        if (p.settlement && p.settlement.state !== 'settling') continue;
        await this.settleParticipant(ctx, p, plan);
      }
      await this.finishMatch(match);
    } catch (err) {
      // A failed attempt hands the match back (`scoring` → `ended`), so the
      // job's own retries (2-16 s) settle it. Kept in `scoring`, nothing could
      // claim it again before SETTLE_STALE_MS and the sweep (2-3 min), long
      // after the client stopped polling (M28 R2: a staging Training result
      // stayed `pending`, the Captain went home with none). The sweep backs
      // off, and gives up after MAX_SETTLE_ATTEMPTS.
      await this.releaseMatch(match, err);
      throw err;
    }
  }

  /**
   * `scoring` → `ended` for this attempt's own claim (its `scoringAt`), with
   * the time the sweep may retry it. At MAX_SETTLE_ATTEMPTS the sweep stops:
   * fix the cause, then set the match's `settleAttempts` to 0 to retry it.
   */
  private async releaseMatch(match: MatchRow, err: unknown): Promise<void> {
    if (!match.scoringAt) return;
    const attempts = match.settleAttempts ?? 1;
    if (attempts >= MAX_SETTLE_ATTEMPTS) {
      this.logger.error(
        `match ${String(match._id)}: settle failed ${attempts} times, the sweep stops retrying it ` +
          `(fix the cause, then set settleAttempts to 0). Last error: ${String(err)}`,
      );
    }
    const retryAt = new Date(
      this.clock.now().getTime() + settleRetryDelayMs(attempts),
    );
    await this.repo
      .releaseScoringClaim(match._id, match.scoringAt, retryAt)
      .catch((err) =>
        this.logger.error(`match ${String(match._id)} release: ${String(err)}`),
      );
  }

  /**
   * G04: a Captain who left a live Drift Club room is settled at once (own
   * telemetry only; room-wide cross-checks run when the room ends). The room
   * settlement later skips them.
   */
  async settleClubParticipant(
    matchId: string,
    ticketId: string,
  ): Promise<void> {
    const match = await this.repo.findById(matchId);
    if (
      !match ||
      match.mode !== GameModeCode.DRIFT_CLUB ||
      match.status !== MatchStatus.LIVE
    ) {
      return;
    }
    const p = match.participants.find((x) => x.ticketId === ticketId);
    if (!p || p.exit === null || p.settlement) return;
    const ctx = await this.context(match, [ticketId]);
    const plan = ctx.plan.participants.find((x) => x.ticketId === ticketId);
    if (plan) await this.settleParticipant(ctx, p, plan);
  }

  // ── Match level ───────────────────────────────────────────────────────

  /** `ended → scoring` (or a stale `scoring`); null when nothing to do. */
  private async claimMatch(matchId: string): Promise<MatchRow | null> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const match = await this.repo.findById(matchId);
      if (!match) return null;
      const now = this.clock.now();
      const stale =
        match.status === MatchStatus.SCORING &&
        (!match.scoringAt ||
          match.scoringAt.getTime() < now.getTime() - SETTLE_STALE_MS);
      if (match.status !== MatchStatus.ENDED && !stale) return null;
      const claimed = await this.repo.casUpdate(match._id, match.rev, {
        $set: { status: MatchStatus.SCORING, scoringAt: now },
        $inc: { settleAttempts: 1 },
      });
      if (claimed) return claimed;
    }
    return null;
  }

  private async finishMatch(match: MatchRow): Promise<void> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const fresh = await this.repo.findById(String(match._id));
      if (!fresh || fresh.status !== MatchStatus.SCORING) return;
      const open = fresh.participants.some(
        (p) => !p.settlement || p.settlement.state === 'settling',
      );
      if (open) return; // a participant failed; the job retries
      const done = await this.repo.casUpdate(fresh._id, fresh.rev, {
        $set: { status: MatchStatus.SETTLED, settledAt: this.clock.now() },
      });
      if (done) {
        await this.bots.releaseForMatch(fresh._id);
        return;
      }
    }
  }

  private async context(
    match: MatchRow,
    onlyTickets?: string[],
  ): Promise<SettleContext> {
    const validation = await this.validation.validateMatch(
      String(match._id),
      onlyTickets,
    );
    const slots: SlotScore[] = validation.participants.map((v) => ({
      slot: v.slot,
      ticketId: v.ticketId,
      score: v.score,
      voided: v.verdict === Verdict.VOID,
    }));
    for (const bot of match.bots ?? []) {
      slots.push({
        slot: bot.slot,
        ticketId: null,
        score: this.bots.traceScore(
          bot.seed,
          await this.bots.skillFor(match.config.snapshot_id, bot.profile),
          match.durationS ?? 0,
          match.windows,
          match.config.scoring_v,
        ),
        voided: false,
      });
    }

    let gameModeId: string | null = null;
    let legacyIdentity: string | null = null;
    try {
      const gm = await this.gamemodes.findByCode(match.mode);
      gameModeId = String(gm._id);
      legacyIdentity =
        gm.identity ?? legacyIdentitiesForCode(match.mode)[0] ?? null;
    } catch (err) {
      this.logger.warn(`No game mode row for ${match.mode}: ${String(err)}`);
      legacyIdentity = legacyIdentitiesForCode(match.mode)[0] ?? null;
    }
    const rules = await this.scoreConfig
      .getRewardRules(match.mode, gameModeId ?? undefined)
      .catch(() => null);
    const economy = await this.config.get('economy');
    const plan = planMatch(match, slots, rules?.mo01?.draw_tolerance_bp ?? 50);
    // Captain Level before this match's LXP: a participant settled by an
    // earlier attempt already has its LXP, so its stored bar wins.
    const levels = new Map<number, number>();
    await Promise.all(
      [
        ...match.participants.map((p) => ({
          slot: p.slot,
          userId: String(p.userId),
          known:
            p.settlement?.levelBefore?.level ??
            p.settlement?.result?.progress?.level?.before.level ??
            null,
        })),
        ...(match.bots ?? []).map((b) => ({
          slot: b.slot,
          userId: String(b.userId),
          known: null,
        })),
      ].map(async (s) => {
        const level =
          s.known ??
          (
            await this.users
              .findLeanById(s.userId, { level: 1 })
              .catch(() => null)
          )?.level;
        if (level) levels.set(s.slot, level);
      }),
    );
    // G06 result cards: every seat's photo, frames, title and car as equipped now
    // (Captains and leased bots alike); a seat that can't be read shows the blank identity.
    const seats = [
      ...match.participants.map((p) => ({
        slot: p.slot,
        userId: String(p.userId),
      })),
      ...(match.bots ?? []).map((b) => ({
        slot: b.slot,
        userId: String(b.userId),
      })),
    ];
    const [byUser, starter] = await Promise.all([
      this.identityReader
        .read(seats.map((s) => s.userId))
        .catch(() => new Map<string, StandingIdentity>()),
      starterArt(this.config),
    ]);
    const identities = new Map<number, StandingIdentity>();
    for (const s of seats) {
      const id = byUser.get(s.userId);
      if (id) identities.set(s.slot, id);
    }
    return {
      match,
      validation,
      plan,
      rules,
      basePayRc: economy.base_pay_rc,
      gameModeId,
      legacyIdentity,
      levels,
      identities,
      blankArt: blankArtView(starter),
    };
  }

  // ── Participant level ─────────────────────────────────────────────────

  private async settleParticipant(
    ctx: SettleContext,
    p: MatchParticipant,
    plan: ParticipantPlan,
  ): Promise<void> {
    const { match } = ctx;
    const now = this.clock.now();
    const claimed = await this.repo.claimSettlement(
      match._id,
      p.ticketId,
      now,
      new Date(now.getTime() - SETTLE_STALE_MS),
    );
    if (!claimed) return;
    try {
      await this.settleClaimed(ctx, p, plan, now);
    } catch (err) {
      // As settleMatch: the claim goes back at once (steps already done stay
      // marked, so a retry never pays twice).
      await this.repo
        .releaseSettlementClaim(match._id, p.ticketId, now)
        .catch((e) =>
          this.logger.error(
            `match ${String(match._id)} ticket ${p.ticketId} release: ${String(e)}`,
          ),
        );
      throw err;
    }
  }

  /** One participant's settlement, under the claim taken at `now`. */
  private async settleClaimed(
    ctx: SettleContext,
    p: MatchParticipant,
    plan: ParticipantPlan,
    now: Date,
  ): Promise<void> {
    const { match } = ctx;
    const fresh = (await this.repo.findById(String(match._id)))!;
    const me = fresh.participants.find((x) => x.ticketId === p.ticketId)!;
    const done = new Set(me.settlement?.steps ?? []);

    const userId = String(p.userId);
    const verdict =
      ctx.validation.participants.find((v) => v.ticketId === p.ticketId)
        ?.verdict ?? Verdict.NONE;
    const state =
      verdict === Verdict.VOID
        ? 'voided'
        : verdict === Verdict.HOLD
          ? 'held'
          : 'settled';
    const paid = state === 'settled' && match.progression;

    // Session streak (MO-02, RA F#7: per play session; a draw keeps it).
    const prior = await this.repo.lastSessionSettlement(
      userId,
      p.playSessionId,
      match.mode,
      match._id,
      match.endedAt ?? now,
    );
    const streakBefore = prior?.streakAfter ?? 0;
    const streakAfter =
      plan.outcome === 'win'
        ? streakBefore + 1
        : plan.outcome === 'draw'
          ? streakBefore
          : 0;
    // EB-01: first match of this mode on the Riyadh day, only when paid (A-4).
    const firstOfDay =
      paid &&
      plan.rewardExit === 'completed' &&
      !!match.dayKey &&
      (match.mode === GameModeCode.DRIFT_DUEL ||
        match.mode === GameModeCode.ELIMINATION) &&
      !(await this.repo.firstOfDayUsed(
        userId,
        match.mode,
        match.dayKey,
        match._id,
      ));

    const startAt = match.startedAt
      ? new Date(match.startedAt.getTime() + p.joinTick * TICK_MS)
      : null;
    const outAt =
      plan.outTick !== null && match.startedAt
        ? new Date(match.startedAt.getTime() + plan.outTick * TICK_MS)
        : null;
    const endAt =
      outAt ??
      (match.durationS === null
        ? (p.exitAt ?? match.endedAt)
        : (match.endsAt ?? match.endedAt));

    // G06: the Captain Level before the LXP grant, saved before the grant so a
    // retry after it (the grant is idempotent) still has the first bar.
    const stored = me.settlement?.result?.progress ?? null;
    let levelBefore =
      me.settlement?.levelBefore ?? stored?.level?.before ?? null;
    if (paid && !levelBefore) {
      levelBefore = await this.levelNow(userId);
      if (levelBefore) {
        await this.repo.setSettlementFields(match._id, p.ticketId, {
          levelBefore,
        });
      }
    }

    const result = await this.rewards(ctx, p, plan, {
      paid,
      streakAfter,
      firstOfDay,
      at: endAt ?? now,
    });

    // Rank (ranked + paid only): RXP through the rank engine. M28 R2: the
    // step is marked after the RXP and its result are saved; a retry before
    // that runs applyRank again, which never writes a match twice.
    if (paid && match.ranked && !done.has(STEP.RANK)) {
      result.rxp = await this.applyRank(
        ctx,
        p,
        me,
        plan,
        streakBefore,
        streakAfter,
      );
      await this.repo.setSettlementFields(match._id, p.ticketId, {
        result: { ...result },
      });
      await this.repo.claimSettlementStep(match._id, p.ticketId, STEP.RANK);
    } else if (done.has(STEP.RANK)) {
      result.rxp = me.settlement?.result?.rxp ?? null;
    }

    result.progress = paid
      ? await this.progress(
          userId,
          String(match._id),
          result,
          levelBefore,
          stored,
          startAt,
        )
      : null;

    await this.repo.setSettlementFields(match._id, p.ticketId, {
      verdict,
      paid,
      outcome: plan.outcome,
      position: plan.position,
      rewardExit: plan.rewardExit,
      streakAfter,
      firstOfDay,
      matchStartAt: startAt,
      matchEndAt: endAt ?? null,
      eliminatedAt: plan.placement?.reason === 'cut' ? outAt : null,
      result,
    });

    // Crew season score (W1), also at 0 RXP: only after `paid` is stored, so
    // this match counts toward the member's qualification. Queued and
    // coalesced per crew; a retried settle only queues it again.
    if (paid && match.ranked) {
      await this.crewScores
        .addMatchRankXp(userId)
        .catch((err) => this.logger.error(`addMatchRankXp: ${String(err)}`));
    }

    if (paid) {
      await this.fanOut(ctx, p, plan, result, done, {
        startAt,
        endAt: endAt ?? now,
        streakAfter,
        firstOfDay,
      });
    }
    if (!done.has(STEP.HISTORY)) {
      await this.step(match, p, STEP.HISTORY, () =>
        this.writeHistory(ctx, p, plan, result, state === 'voided'),
      );
    }

    await this.repo.setSettlementFields(match._id, p.ticketId, {
      state,
      settledAt: this.clock.now(),
    });

    if (!done.has(STEP.NOTIFY)) {
      await this.step(match, p, STEP.NOTIFY, () => {
        this.socket.emitToUser(userId, 'match:result', {
          match_id: String(match._id),
          mode: match.mode,
          status: state,
          notice:
            state === 'voided'
              ? 'validation_issue'
              : state === 'held'
                ? 'under_review'
                : null,
          ...result,
        } satisfies MatchResultView);
      });
    }
  }

  /** Runs a fan-out step at most once; a failure is logged, never thrown. */
  private async step(
    match: MatchRow,
    p: MatchParticipant,
    name: string,
    run: () => Promise<void> | void,
  ): Promise<void> {
    if (!(await this.repo.claimSettlementStep(match._id, p.ticketId, name))) {
      return;
    }
    try {
      await run();
    } catch (err) {
      this.logger.error(
        `settle step ${name} match=${String(match._id)} user=${String(p.userId)}: ${String(err)}`,
      );
    }
  }

  // ── Rewards: EXP, RC, LXP ─────────────────────────────────────────────

  private async rewards(
    ctx: SettleContext,
    p: MatchParticipant,
    plan: ParticipantPlan,
    opts: { paid: boolean; streakAfter: number; firstOfDay: boolean; at: Date },
  ): Promise<ResultBody> {
    const { match, rules } = ctx;
    const userId = String(p.userId);
    const matchId = String(match._id);
    const base: ResultBody = {
      outcome: plan.outcome,
      position: plan.position,
      // BF33 · Rank #4: a match that ended inside the Captain's 90 s counts
      // as completed, so the result reads finished, not disconnected.
      exit: endedInsideRejoinWindow(match, p)
        ? ('finished' as MatchResultView['exit'])
        : (p.exit ?? ('finished' as MatchResultView['exit'])),
      stats: plan.stats,
      exp: { lines: [], base: 0, position_multiplier_pct: 100, final: 0 },
      rc: {
        base: 0,
        from_exp: 0,
        base_pay: 0,
        prosperity_index: 1,
        granted: 0,
      },
      lxp: { base: 0, multiplier: 1, granted: 0 },
      rxp: null,
      standings: this.standings(ctx),
      blank_art: { ...ctx.blankArt },
      identity: { ...(ctx.identities.get(p.slot) ?? NO_IDENTITY) },
    };
    if (!match.progression || !rules) return base;

    if (match.mode === GameModeCode.TRAINING) {
      return this.trainingRewards(ctx, p, plan, base, opts);
    }
    if (match.mode === GameModeCode.DRIFT_CLUB) {
      // DC-R8/R13: challenge RC was paid live per challenge; no Base pay, EXP or LXP.
      const club = await this.club.session(match, p, opts.at);
      return {
        ...base,
        rc: {
          base: club.view.rc_counted,
          from_exp: 0,
          base_pay: 0,
          prosperity_index: club.view.prosperity_index,
          granted: club.view.rc_granted,
          cap: club.view.cap,
          today: club.view.rc_today,
        },
        club: club.view,
      };
    }
    let exp: ExpBreakdown | null = null;
    if (match.mode === GameModeCode.DRIFT_DUEL) {
      exp = duelExp({
        rules,
        stats: plan.stats,
        outcome: plan.outcome ?? 'loss',
        exit: plan.rewardExit,
        streak: opts.streakAfter,
        firstOfDay: opts.firstOfDay,
      });
    } else if (match.mode === GameModeCode.ELIMINATION) {
      exp = eliminationExp({
        rules,
        stats: plan.stats,
        position: plan.position ?? 5,
        draw: plan.draw,
        exit: plan.rewardExit,
        streak: opts.streakAfter,
        firstOfDay: opts.firstOfDay,
      });
    }
    if (!exp) return base; // Drift Club: challenge RC is G04 (T24)

    const rc: MatchRcBreakdown = matchRc(
      rules,
      exp.final,
      plan.rewardExit,
      ctx.basePayRc,
    );
    const out: ResultBody = {
      ...base,
      exp: {
        lines: exp.lines.map((l) => ({ ...l })),
        base: exp.base,
        position_multiplier_pct: exp.position_multiplier_pct,
        final: exp.final,
      },
      rc: {
        base: rc.base,
        from_exp: rc.from_exp,
        base_pay: rc.base_pay,
        prosperity_index: 1,
        granted: 0,
      },
      lxp: { base: exp.final, multiplier: 1, granted: 0 },
    };
    if (!opts.paid) return out;

    const rcGrant = await this.wallet.grant({
      userId,
      asset: LedgerAsset.RC,
      amount: rc.base,
      // Tycoon #13: the Prosperity Index is applied to each Income line
      // separately, each rounded down, so the slip adds up.
      lines: [rc.from_exp, rc.base_pay],
      source: WalletSource.MATCH,
      idempotencyKey: matchGrantKey(matchId, userId, LedgerAsset.RC),
      referenceType: 'match',
      referenceId: matchId,
      meta: {
        mode: match.mode,
        from_exp: rc.from_exp,
        base_pay: rc.base_pay,
        exp: exp.final,
      },
    });
    // M24: a live LXP Boost weekend (2×) vs the Daily boost: the higher only.
    const multiplier = await this.lxpBoosts.multiplierFor(
      userId,
      opts.at,
      await this.liveEvents.lxpMultiplierAt(opts.at),
    );
    const lxpGrant = await this.wallet.grant({
      userId,
      asset: LedgerAsset.LXP,
      amount: exp.final,
      source: WalletSource.MATCH,
      idempotencyKey: matchGrantKey(matchId, userId, LedgerAsset.LXP),
      referenceType: 'match',
      referenceId: matchId,
      multiplier,
      meta: { mode: match.mode },
    });
    out.rc.granted = rcGrant.granted;
    out.rc.prosperity_index = rcGrant.prosperityIndex ?? 1;
    if (rcGrant.linesGranted) {
      [out.rc.from_exp_paid, out.rc.base_pay_paid] = rcGrant.linesGranted;
    }
    out.lxp.multiplier = multiplier;
    out.lxp.granted = lxpGrant.granted;
    return out;
  }

  /** Training R8–R12: LXP = floor(points ÷ 200), 150 per Riyadh day; no RC/RXP. */
  private async trainingRewards(
    ctx: SettleContext,
    p: MatchParticipant,
    plan: ParticipantPlan,
    base: ResultBody,
    opts: { paid: boolean; at: Date },
  ): Promise<ResultBody> {
    const { match, rules } = ctx;
    const userId = String(p.userId);
    const lxp = trainingLxp(rules!, plan.stats.drift_points);
    const cap = rules!.training?.daily_cap_lxp ?? 0;
    const out: ResultBody = {
      ...base,
      exp: {
        lines: [
          { id: ExpLineId.TR_07, input: plan.stats.drift_points, exp: lxp },
        ],
        base: lxp,
        position_multiplier_pct: 100,
        final: lxp,
      },
      lxp: { base: lxp, multiplier: 1, granted: 0, cap, today: null },
    };
    if (!opts.paid) return out;
    // M24: a live LXP Boost weekend (2×) vs the Daily boost: the higher only.
    const multiplier = await this.lxpBoosts.multiplierFor(
      userId,
      opts.at,
      await this.liveEvents.lxpMultiplierAt(opts.at),
    );
    const grant = await this.wallet.grantCapped({
      userId,
      asset: LedgerAsset.LXP,
      amount: lxp,
      source: WalletSource.TRAINING,
      idempotencyKey: matchGrantKey(String(match._id), userId, LedgerAsset.LXP),
      referenceType: 'match',
      referenceId: String(match._id),
      capKey: TRAINING_LXP_CAP_KEY,
      cap,
      multiplier,
      meta: { mode: match.mode, drift_points: plan.stats.drift_points },
    });
    out.lxp = {
      base: grant.base,
      multiplier,
      granted: grant.granted,
      cap,
      today: grant.today,
    };
    await this.trainingBests.raise(
      userId,
      plan.stats.best_single_drift,
      match._id,
    );
    return out;
  }

  private standings(ctx: SettleContext): ResultBody['standings'] {
    const bots = new Set((ctx.match.bots ?? []).map((b) => b.slot));
    return ctx.match.roster.map((r) => ({
      slot: r.slot,
      player_id: r.player_id,
      display_name: r.display_name,
      drift_points: ctx.plan.points.get(r.slot) ?? 0,
      position: ctx.plan.positions.get(r.slot) ?? null,
      rank: r.rank.rank,
      bot: bots.has(r.slot),
      level: ctx.levels.get(r.slot) ?? null,
      ...(ctx.identities.get(r.slot) ?? NO_IDENTITY),
    }));
  }

  // ── Post-match progress (G06) ─────────────────────────────────────────

  private async saveProgress(
    match: MatchRow,
    p: MatchParticipant,
    result: ResultBody,
  ): Promise<void> {
    await this.repo.setSettlementFields(match._id, p.ticketId, { result });
  }

  private async levelNow(userId: string): Promise<LevelSnapView | null> {
    try {
      const s = await this.users.getScoreboardLevelSnapshot(userId);
      return levelSnap(s.level, s.current_xp);
    } catch (err) {
      this.logger.warn(`level snapshot ${userId}: ${String(err)}`);
      return null;
    }
  }

  /**
   * The level / rank part of the progress block, read back after the grants
   * (level-ups and promotions pay through MF5 / M08 reward grants, keyed per
   * player); missions and achievements are filled by the fan-out. `level`
   * stays null when the bar before the match could not be read.
   */
  private async progress(
    userId: string,
    matchId: string,
    result: ResultBody,
    before: LevelSnapView | null,
    stored: MatchProgressView | null,
    startAt: Date | null,
  ): Promise<MatchProgressView> {
    const out: MatchProgressView = stored
      ? { ...emptyProgress(), ...stored }
      : emptyProgress();
    // a retry keeps the bar as first shown (later matches move the live level on)
    if (before && !stored?.level) {
      const after = (await this.levelNow(userId)) ?? before;
      const ups: NonNullable<MatchProgressView['level']>['ups'] = [];
      for (const level of levelsReached(before, after)) {
        let g = await this.grants.findByKey(levelUpKey(userId, level));
        // BF69: paid before this match started = a level reached again after a
        // voided match took its LXP back; it pays (and shows) no reward twice.
        if (g?.createdAt && startAt && g.createdAt < startAt) g = null;
        const meta = (g?.meta ?? {}) as { category?: string; rarity?: string };
        ups.push({
          level,
          rc: g?.rc?.granted ?? null,
          item_code: g?.item?.itemCode ?? null,
          category: meta.category ?? null,
          rarity: meta.rarity ?? null,
          item_pending:
            g?.item?.status === RewardGrantItemStatus.PENDING_CATALOG,
        });
      }
      out.level = { before, after, ups };
    }

    if (result.rxp?.promoted === 'full_rank' && !stored?.rank_reward) {
      const state = await this.rankStates.ensureForUser(userId);
      const [rc, item] = await Promise.all([
        this.grants.findByKey(
          rankPromotionKey(userId, state.seasonId, state.rank),
        ),
        this.grants.findByKey(rankItemKey(userId, state.rank)),
      ]);
      out.rank_reward = rankRewardOf(result.rxp.after.rank, matchId, rc, item);
    }
    return out;
  }

  // ── Rank ──────────────────────────────────────────────────────────────

  /**
   * BF69: the RXP is worked out from the rank row and written only while the
   * row is still there; when a voided match was taken off it in between, it is
   * worked out again from the new place.
   */
  private async applyRank(
    ...args: Parameters<MatchSettleService['applyRankOnce']>
  ): Promise<RxpBlockView | null> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.applyRankOnce(...args);
      } catch (err) {
        if (!(err instanceof RankStateChangedError)) throw err;
        if (attempt >= RANK_ATTEMPTS) throw err;
      }
    }
  }

  private async applyRankOnce(
    ctx: SettleContext,
    p: MatchParticipant,
    me: MatchParticipant,
    plan: ParticipantPlan,
    streakBefore: number,
    streakAfter: number,
  ): Promise<RxpBlockView | null> {
    const { match } = ctx;
    if (
      match.mode !== GameModeCode.DRIFT_DUEL &&
      match.mode !== GameModeCode.ELIMINATION
    ) {
      return null;
    }
    const userId = String(p.userId);
    // A match running at the reset counts for the season it started in
    // (Rank Algorithm #16, BF21).
    const [state, config] = await Promise.all([
      this.rankStates.ensureForSeasonAt(
        userId,
        match.startedAt ?? match.createdAt ?? new Date(),
      ),
      this.rankConfig.getActive(),
    ]);
    if (!state) {
      // BF19 §75.9: no current season, so no RXP; the rest of the match settles.
      console.error(
        `match ${String(match._id)}: no active season, RXP skipped for ${userId}`,
      );
      return null;
    }
    // M28 R2: an earlier attempt may have written this match's RXP already
    // (the rank row keeps the match id). Then its saved ladder is the start,
    // so the result is the same and nothing is written twice. Otherwise the
    // ladder is saved before the write.
    const matchId = String(match._id);
    const already = (state.rankedMatchIds ?? []).includes(matchId);
    const saved = me.settlement?.rankBefore ?? null;
    let start: RankLadderSnapshot;
    if (already && saved && saved.seasonId === state.seasonId) {
      start = this.rankProgression.toSnapshot(saved);
    } else {
      start = this.rankProgression.toSnapshot(state);
      if (already) {
        this.logger.warn(
          `match ${matchId}: RXP of ${userId} already applied, no saved ladder; the result starts from the current one`,
        );
      } else {
        await this.repo.setSettlementFields(match._id, p.ticketId, {
          rankBefore: { ...start, seasonId: state.seasonId },
        });
      }
    }
    const self = start.rank;
    const botSlots = new Set((match.bots ?? []).map((b) => b.slot));
    // Peers at their rank when the match started; a bot counts as the
    // Captain's own rank (Rank Algorithm #30).
    const rankOf = (slot: number): PlayerRankNo => {
      if (botSlots.has(slot)) return self;
      const r = match.roster.find((x) => x.slot === slot);
      return r ? RANK_NO[r.rank.rank] : self;
    };
    const exitKind =
      plan.rewardExit === 'quit'
        ? RankExitKind.QUIT
        : plan.rewardExit === 'disconnect'
          ? RankExitKind.DISCONNECT
          : RankExitKind.NONE;
    const kmh = plan.stats.peak_drift_speed_dkmh / 10;

    let calc: RankXpCalcResult;
    if (match.mode === GameModeCode.DRIFT_DUEL) {
      const other = match.roster.find((r) => r.slot !== p.slot);
      calc = this.rankXp.calculate(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome:
            plan.outcome === 'win'
              ? RankMatchOutcome.WIN
              : plan.outcome === 'draw'
                ? RankMatchOutcome.DRAW
                : RankMatchOutcome.LOSS,
          playerRank: self,
          opponentRank: other ? rankOf(other.slot) : self,
          playerDriftScore: plan.stats.drift_points,
          opponentDriftScore: other
            ? (ctx.plan.points.get(other.slot) ?? 0)
            : 0,
          highestSingleDriftScore: plan.stats.best_single_drift,
          topSpeedKmh: kmh,
          duelWinStreakBeforeMatch: streakBefore,
          exitKind,
        },
        config,
      );
    } else {
      const me = plan.placement;
      calc = this.rankXp.calculate(
        {
          mode: RankedMode.ELIMINATION,
          position: plan.position ?? 5,
          lobbySize: match.roster.length,
          playerDriftScore: plan.stats.drift_points,
          highestSingleDriftScore: plan.stats.best_single_drift,
          topSpeedKmh: kmh,
          reachedFinal3:
            plan.rewardExit === 'completed' && (plan.position ?? 5) <= 3,
          playerRank: self,
          peers: ctx.plan.placements
            .filter((x) => x.slot !== p.slot)
            .map((x) => ({
              rank: rankOf(x.slot),
              driftScore: ctx.plan.points.get(x.slot) ?? 0,
              position: x.position,
              outlastedByPlayer: x.position > (plan.position ?? 5),
            })),
          quitAfterFinal3: (me?.aliveAtLeave ?? 5) <= 3,
          exitKind,
        },
        config,
      );
    }

    const applied = await this.rankProgression.applyToUser(
      userId,
      calc.total_rank_xp,
      {
        matchId: String(match._id),
        seasonId: state.seasonId,
        config,
        currentState: state,
        ...(match.mode === GameModeCode.DRIFT_DUEL
          ? { duelWinStreakAfterMatch: streakAfter }
          : {}),
        now: this.clock.now(),
        oncePerMatch: true,
        before: start,
      },
    );

    const effective = effectiveBoardRankXpDelta({
      previousRankXp: applied.previous.rankXp,
      currentRankXp: applied.state.rankXp,
      calculatedDelta: calc.total_rank_xp,
      events: applied.events,
    });
    // Once per match, with the attempt that wrote the RXP.
    if (ctx.gameModeId && effective !== 0 && applied.applied) {
      await this.leaderboards
        .applyRankXpDelta(userId, ctx.gameModeId, effective)
        .catch((err) => this.logger.error(`applyRankXpDelta: ${String(err)}`));
    }

    const lines = rxpLines(calc);
    if (effective !== calc.total_rank_xp) {
      lines.push({ id: 'FLOOR', rxp: effective - calc.total_rank_xp });
    }
    const promoted = applied.events.some(
      (e) => e.type === RankProgressionEventType.FULL_RANK_PROMOTE,
    )
      ? 'full_rank'
      : applied.events.some(
            (e) => e.type === RankProgressionEventType.SUB_TIER_PROMOTE,
          )
        ? 'sub_tier'
        : null;
    const view = async (s: {
      rank: PlayerRankNo;
      subTier: number;
      rankXp: number;
    }) => {
      const ref = rankRefOf(s.rank, s.subTier);
      // G06 Rank step bar: RXP of the current sub-tier (rank config)
      const need = await this.rankConfig
        .getXpPerSubTier(s.rank)
        .catch(() => null);
      return {
        rank: ref.rank,
        sub_tier: ref.sub_tier,
        rank_xp: s.rankXp,
        need,
      };
    };
    return {
      lines,
      total: calc.total_rank_xp,
      before: await view(applied.previous),
      after: await view(applied.state),
      promoted,
    };
  }

  // ── Fan-out ───────────────────────────────────────────────────────────

  private async fanOut(
    ctx: SettleContext,
    p: MatchParticipant,
    plan: ParticipantPlan,
    result: ResultBody,
    done: Set<string>,
    t: {
      startAt: Date | null;
      endAt: Date;
      streakAfter: number;
      firstOfDay: boolean;
    },
  ): Promise<void> {
    const { match } = ctx;
    const userId = String(p.userId);
    const playSeconds = t.startAt
      ? Math.max(
          0,
          Math.floor((t.endAt.getTime() - t.startAt.getTime()) / 1000),
        )
      : 0;

    if (!done.has(STEP.MISSIONS)) {
      await this.step(match, p, STEP.MISSIONS, async () => {
        const { changes } = await this.missions.applyForSettledMatch({
          userId,
          gameModeIdentity: ctx.legacyIdentity,
          roomType: roomTypeOf(match),
          position: plan.position ?? 0,
          dnfReason: dnfOf(plan),
          finishTimeSec: playSeconds,
          driftScore: plan.stats.drift_points,
          topSpeed: plan.stats.peak_drift_speed_dkmh / 10,
          highestSingleDriftScore: plan.stats.best_single_drift,
          serverSettle: true,
          isDraw: plan.draw,
          isTop2: plan.position !== null && plan.position <= 2,
          playSeconds,
        });
        // M24 Live Events missions: same match, same task rules (never throws).
        const eventMissions = await this.liveEvents.applyMatch({
          userId,
          mode: resolveMissionModeFromMatch(
            ctx.legacyIdentity,
            roomTypeOf(match),
          ),
          position: plan.position ?? 0,
          finished: dnfOf(plan) === DoNotFinishReason.NONE,
          isDraw: plan.draw,
          isTop2: plan.position !== null && plan.position <= 2,
          playSeconds,
          driftScore: plan.stats.drift_points,
          topSpeed: plan.stats.peak_drift_speed_dkmh / 10,
          highestSingleDriftScore: plan.stats.best_single_drift,
          at: t.endAt,
        });
        if (result.progress) {
          result.progress.missions = changes;
          result.progress.event_missions = eventMissions;
          result.progress.bpxp = bpxpOfMissions([...changes, ...eventMissions]);
          // saved with the step: a retry skips a claimed step (G06)
          await this.saveProgress(match, p, result);
        }
      });
    }

    // Achievements R3/R6: Auto Rooms only (public Drift Club counts, G04).
    if (
      !done.has(STEP.ACHIEVEMENTS) &&
      match.roomKind === 'auto' &&
      match.mode === GameModeCode.DRIFT_CLUB
    ) {
      await this.step(match, p, STEP.ACHIEVEMENTS, async () => {
        await this.clubAchievements(match, p, plan, result, t.endAt);
        // saved with the step: a retry skips a claimed step (G06)
        if (result.progress) await this.saveProgress(match, p, result);
      });
    }
    if (
      !done.has(STEP.ACHIEVEMENTS) &&
      match.roomKind === 'auto' &&
      (match.mode === GameModeCode.DRIFT_DUEL ||
        match.mode === GameModeCode.ELIMINATION)
    ) {
      await this.step(match, p, STEP.ACHIEVEMENTS, async () => {
        // BF70 · TC-277: the tiers owned before this match (a lost streak keeps them)
        const earned = await this.earnedTiers(userId);
        const detail = await this.achievementProgress.recordServerMatchDetailed(
          userId,
          {
            mode: match.mode as 'drift_duel' | 'elimination',
            won: plan.outcome === 'win',
            draw: plan.draw,
            position: plan.rewardExit === 'completed' ? plan.position : null,
          },
        );
        const defs = await this.achievementRewards.defs();
        const grants: Record<
          string,
          MatchProgressView['achievements'][number]['grants']
        > = {};
        for (const def of defs.achievements) {
          const total = detail[def.task_key]?.after;
          if (total === undefined || def.mode !== String(match.mode)) continue;
          const paidTiers = await this.achievementRewards.grantForTotal(
            userId,
            def.id,
            total,
            { matchId: String(match._id) },
          );
          grants[def.id] = paidTiers.map((g) => ({
            tier: g.tier,
            tier_name: g.tierName,
            title_id: g.titleId,
            rc: g.rc?.granted ?? null,
          }));
        }
        if (result.progress) {
          result.progress.achievements = achievementRows(
            defs.achievements,
            String(match.mode),
            detail,
            grants,
            earned,
          );
          await this.saveProgress(match, p, result);
        }
      });
    }

    if (
      !done.has(STEP.RECENT) &&
      (match.mode === GameModeCode.DRIFT_DUEL ||
        match.mode === GameModeCode.ELIMINATION)
    ) {
      await this.step(match, p, STEP.RECENT, async () => {
        // Captains only: a bot is never a Recent Player (BF37, Game Modes #39;
        // the rule itself is RecentPlayerService.recordEncounter's).
        const others = match.participants
          .filter((x) => x.slot !== p.slot)
          .map((x) => String(x.userId));
        for (const other of new Set(others)) {
          await this.recentPlayers.recordEncounter(
            userId,
            other,
            ctx.gameModeId,
            { match_id: String(match._id) },
          );
        }
      });
    }

    // Crew EXP R14: final match EXP of an Auto Room match (lifetime, display only).
    if (
      !done.has(STEP.CREW_EXP) &&
      match.roomKind === 'auto' &&
      result.exp.final > 0
    ) {
      await this.step(match, p, STEP.CREW_EXP, () =>
        this.crew.addMatchExp(userId, result.exp.final),
      );
    }

    if (!done.has(STEP.COMPLETED) && plan.rewardExit === 'completed') {
      await this.step(match, p, STEP.COMPLETED, async () => {
        await this.users.recordCompletedMatch(
          userId,
          String(match._id),
          plan.outcome,
        );
      });
    }

    if (!done.has(STEP.ANALYTICS)) {
      await this.step(match, p, STEP.ANALYTICS, () => {
        this.analytics.emit({
          name: 'match_end',
          userId,
          params: {
            mode: match.mode,
            room_type:
              match.roomKind === 'auto'
                ? 'matchmaking'
                : match.roomKind === 'custom'
                  ? 'custom'
                  : 'solo',
            result: analyticsResult(match, plan),
            position: plan.position ?? 0,
            drift_pts: plan.stats.drift_points,
            longest_drift_s: Math.floor(plan.stats.longest_drift_ms / 1000),
            peak_speed_kmh: Math.floor(plan.stats.peak_drift_speed_dkmh / 10),
            rank_xp_delta: result.rxp?.total ?? 0,
            rc_earned: result.rc.granted,
            duration_s: playSeconds,
            streak: t.streakAfter,
            first_of_day: t.firstOfDay,
          },
        });
      });
    }
  }

  /** The highest tier each achievement counter already earned (kept for life). */
  private async earnedTiers(userId: string): Promise<Record<string, number>> {
    const { data } = await this.achievementProgress.findByUserId(userId);
    const tasks: Record<string, { unlockedTiers?: number[] }> =
      data?.tasks ?? {};
    return Object.fromEntries(
      Object.entries(tasks).map(([key, t]) => [
        key,
        Math.max(0, ...(t?.unlockedTiers ?? [])),
      ]),
    );
  }

  /**
   * G04 Achievements step of a public Drift Club visit: ACH-007 drift points
   * count here; ACH-006 challenge wins and ACH-005 photos were counted live,
   * so their rows show this visit's share (PST-22b).
   */
  private async clubAchievements(
    match: MatchRow,
    p: MatchParticipant,
    plan: ParticipantPlan,
    result: ResultBody,
    endAt: Date,
  ): Promise<void> {
    const userId = String(p.userId);
    const detail: Partial<Record<string, { before: number; after: number }>> =
      await this.achievementProgress.recordServerMatchDetailed(userId, {
        mode: 'drift_club',
        driftPoints: plan.stats.drift_points,
      });
    const session = await this.club.session(match, p, endAt);
    const now = (await this.achievementProgress.findByUserId(userId)).data;
    const live: [AchievementTaskKey, number][] = [
      [AchievementTaskKey.WIN_MICRO_CHALLENGES, session.paidWins],
      [AchievementTaskKey.PHOTO_SNAPS, session.view.photos],
    ];
    for (const [key, n] of live) {
      const after = now?.tasks?.[key]?.value ?? 0;
      if (n > 0) detail[key] = { before: Math.max(0, after - n), after };
    }
    const defs = await this.achievementRewards.defs();
    const grants: Record<
      string,
      MatchProgressView['achievements'][number]['grants']
    > = {};
    for (const def of defs.achievements) {
      const total = detail[def.task_key]?.after;
      if (total === undefined || def.mode !== 'drift_club') continue;
      const paidTiers = await this.achievementRewards.grantForTotal(
        userId,
        def.id,
        total,
        { matchId: String(match._id) },
      );
      grants[def.id] = paidTiers.map((g) => ({
        tier: g.tier,
        tier_name: g.tierName,
        title_id: g.titleId,
        rc: g.rc?.granted ?? null,
      }));
    }
    if (result.progress) {
      result.progress.achievements = achievementRows(
        defs.achievements,
        'drift_club',
        detail,
        grants,
      );
    }
  }

  /** History rows for profile / match history (T30/T31), every state. */
  private async writeHistory(
    ctx: SettleContext,
    p: MatchParticipant,
    plan: ParticipantPlan,
    result: ResultBody,
    voided: boolean,
  ): Promise<void> {
    const { match } = ctx;
    if (!ctx.gameModeId || !match.startedAt) return;
    const matchId = String(match._id);
    await this.history.recordServerMatch(matchId, {
      gameModeId: ctx.gameModeId,
      startedAt: match.startedAt,
      endedAt: match.endedAt ?? this.clock.now(),
      scoreboard: result.standings.map((s) => ({
        player_name: s.display_name,
        playerId: s.player_id,
        drift_score: s.drift_points,
        peak_drift_speed: 0,
        longest_drift_time: 0,
        equipped_avatar: 0,
        equipped_avatarFrame: 0,
      })),
    });
    await this.playerData.recordServerRow(String(p.userId), matchId, {
      roomType: roomTypeOf(match),
      isPrivateRoom: match.roomKind === 'custom',
      position: plan.position ?? 0,
      stayTop2:
        match.mode === GameModeCode.ELIMINATION &&
        plan.position !== null &&
        plan.position <= 2,
      photoSnaps: false,
      microChlWon: [],
      finishTimeSec: Math.floor(plan.stats.active_ms / 1000),
      dnfReason: dnfOf(plan),
      xp: result.lxp.granted,
      coins: result.rc.granted,
      rankXP: result.rxp?.total ?? 0,
      driftScore: plan.stats.drift_points,
      topSpeed: Math.floor(plan.stats.peak_drift_speed_dkmh / 10),
      longestDriftTime: Math.floor(plan.stats.longest_drift_ms / 1000),
      highestSingleDriftScore: plan.stats.best_single_drift,
      reachedFinal3:
        match.mode === GameModeCode.ELIMINATION &&
        plan.rewardExit === 'completed' &&
        (plan.position ?? 5) <= 3,
      // BF29: a draw keeps the win streak (leaderboard Longest Win Streak).
      isDraw: plan.draw,
      settledAt: this.clock.now(),
    });
    // BF84 · Statistics & History #13: voided at settle, so never paid. The
    // row reads NOT COUNTED with nothing in it, as after a late void (BF69).
    if (voided) await this.playerData.markVoided(String(p.userId), matchId);
  }

  // ── Reads ─────────────────────────────────────────────────────────────

  /** `GET /training/today` (TR-R9/R11, TR-06). */
  async trainingToday(userId: string): Promise<{
    lxp_today: number;
    cap: number;
    capped: boolean;
    all_time_best: number;
  }> {
    const rules = await this.scoreConfig.getRewardRules(GameModeCode.TRAINING);
    const cap = rules.training?.daily_cap_lxp ?? 0;
    const [today, best] = await Promise.all([
      this.wallet.dailyCounter(TRAINING_LXP_CAP_KEY, userId),
      this.trainingBests.get(userId),
    ]);
    return {
      lxp_today: today,
      cap,
      capped: today >= cap,
      all_time_best: best,
    };
  }

  /** Account purge (`training-bests` step). */
  deleteTrainingBestsByUserId(userId: string): Promise<number> {
    return this.trainingBests.deleteByUserId(userId);
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's Training bests. */
  exportTrainingBests(userId: string): Promise<unknown[]> {
    return this.trainingBests.findForExport(userId);
  }
}

function roomTypeOf(match: MatchRow): RoomType {
  if (match.mode === GameModeCode.TRAINING) return RoomType.TRAINING;
  return match.roomKind === 'custom'
    ? RoomType.CREATED_ROOM
    : RoomType.ONLINE_ROOM;
}

function dnfOf(plan: ParticipantPlan): DoNotFinishReason {
  if (plan.rewardExit === 'quit') return DoNotFinishReason.QUIT;
  if (plan.rewardExit === 'disconnect') return DoNotFinishReason.DISCONNECTED;
  return DoNotFinishReason.NONE;
}

function analyticsResult(match: MatchRow, plan: ParticipantPlan): string {
  if (plan.rewardExit === 'quit') return 'quit';
  if (plan.rewardExit === 'disconnect') return 'dc';
  if (match.mode === GameModeCode.ELIMINATION)
    return `pos_${plan.position ?? 5}`;
  return plan.outcome ?? 'done';
}

/** RXP lines of the contract `RxpBlock` from the calculator breakdown. */
export function rxpLines(calc: RankXpCalcResult): RxpBlockView['lines'] {
  if (calc.overridden) {
    return [
      {
        id: calc.exitKind === RankExitKind.QUIT ? 'QUIT' : 'DISCONNECT',
        rxp: calc.total_rank_xp,
      },
    ];
  }
  const lines: { id: RxpLineId; rxp: number }[] = [];
  if (calc.mode === RankedMode.DRIFT_DUEL) {
    lines.push({ id: 'BASE', rxp: calc.base_result_xp });
    const diff = calc.base_after_multiplier - calc.base_result_xp;
    if (diff !== 0) lines.push({ id: 'RANK_DIFF', rxp: diff });
    lines.push(
      { id: 'DP', rxp: calc.dp_bonus_xp },
      { id: 'SINGLE_DRIFT', rxp: calc.elite_single_drift_xp },
      { id: 'SPEED', rxp: calc.speed_bonus_xp },
      { id: 'STREAK', rxp: calc.win_streak_xp },
    );
  } else {
    lines.push(
      { id: 'BASE', rxp: calc.placement_xp },
      { id: 'DP', rxp: calc.dp_position_xp },
      { id: 'SINGLE_DRIFT', rxp: calc.elite_single_drift_xp },
      { id: 'SPEED', rxp: calc.speed_bonus_xp },
      { id: 'FINAL3', rxp: calc.final3_survival_xp },
      { id: 'OUTLAST_HIGHER', rxp: calc.outlast_higher_xp },
      { id: 'OUTLAST_SAME', rxp: calc.outlast_same_xp },
    );
  }
  return lines.filter((l) => l.rxp !== 0 || l.id === 'BASE');
}
