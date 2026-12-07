import {
  BadRequestException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { ulid } from '@/common/ids/ulid';
import { AbExclusionsService } from '@/modules/ab-hooks/ab-exclusions.service';
import { countryCodeOf } from '@/modules/config/ab-hooks';
import { AnalyticsExposureService } from '@/modules/analytics/analytics-exposure.service';
import { ClockService } from '@/modules/clock/clock.service';
import {
  AbService,
  paramOf,
  type AbAssignment,
} from '@/modules/config/ab.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { ModeGateService } from '@/modules/config/mode-gate.service';
import {
  MATCHMAKING_DEFAULTS,
  type MatchmakingConfig,
} from '@/modules/config/keys/matchmaking.schema';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { MODE_SIZE } from '@/modules/match/match.constants';
import { MatchService } from '@/modules/match/match.service';
import { MatchRosterService } from '@/modules/match/match-roster.service';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import { MatchStatus } from '@/modules/match/types/match.types';
import {
  MatchIdentityReader,
  NO_IDENTITY,
  type StandingIdentity,
} from '@/modules/match-settle/match-identity';
import { PlayerRankStateService } from '@/modules/player-rank-state/player-rank-state.service';
import { RankConfigService } from '@/modules/rank-config/rank-config.service';
import { RedisService } from '@/modules/redis/redis.service';
import { SocketService } from '@/modules/socket/socket.service';
import { UserService } from '@/modules/user/user.service';
import type { LobbyConfig } from '@/modules/config/keys/lobby.schema';
import {
  formGroups,
  ladderPoints,
  type QueueBand,
} from './matchmaking.matcher';
import {
  MatchmakingEntryRepository,
  QueueEntryRow,
} from './repositories/matchmaking-entry.repository';
import type { EnqueueDto } from './dto/enqueue.dto';
import {
  QUEUE_ERRORS,
  QUEUE_MODES,
  QUEUE_SOCKET_EVENT,
  type QueueMode,
  type QueuePlayerView,
  type QueueView,
} from './types/matchmaking.types';

/**
 * Lobby Config #29 (GDD values, server config key `matchmaking`; these are
 * its defaults): a searching client polls `GET /matchmaking/queue` every
 * 2 s; one silent for 15 s is treated as disconnected (Room R31: no queue
 * hold, the search restarts on reconnect); a claimed group whose match row
 * is not there after 60 s was never formed (its Captains search again).
 * The matcher sweep runs every 2 s on one replica (engineering).
 */
export const QUEUE_SILENT_MS = MATCHMAKING_DEFAULTS.silent_s * 1000;
export const QUEUE_SWEEP_EVERY_MS = 2_000;
export const QUEUE_FORMING_GRACE_MS =
  MATCHMAKING_DEFAULTS.forming_grace_s * 1000;
const SWEEP_LOCK = 'mm:sweep';

/**
 * The band an EX-005 arm gives one search in `mode` (its params
 * `lobby.modes.<mode>.mmr_band` / `_widen` / `_widen_every_s`; unset fields
 * keep the mode's Lobby Config), or undefined when no live arm sets one.
 */
export function armBand(
  mode: QueueMode,
  settings: LobbyConfig['modes']['drift_duel'],
  assignments: Record<string, AbAssignment>,
): QueueBand | undefined {
  const p = (f: string) => paramOf(assignments, `lobby.modes.${mode}.${f}`);
  const band = p('mmr_band') as number | null | undefined;
  const widen = p('mmr_band_widen') as number | null | undefined;
  const every = p('mmr_band_widen_every_s') as number | undefined;
  const cap = p('mmr_band_cap') as number | null | undefined;
  if (
    band === undefined &&
    widen === undefined &&
    every === undefined &&
    cap === undefined
  ) {
    return undefined;
  }
  return {
    band: band === undefined ? settings.mmr_band : band,
    widen: widen === undefined ? settings.mmr_band_widen : widen,
    widenEveryMs: (every ?? settings.mmr_band_widen_every_s) * 1000,
    cap: cap === undefined ? settings.mmr_band_cap : cap,
  };
}
const matchLock = (mode: QueueMode) => `mm:match:${mode}`;

/**
 * Auto Room matchmaking (G02; Room System R1/R3/R27–R32, Lobby Config
 * R1/R4, GMS R18/R30/R37): one MMR queue per mode, new-player pool, bot fill
 * after the per-mode wait, removed-from-queue on a mode switch-off, restart
 * on reconnect, re-queue when a matched Captain leaves before the start.
 * The queue forms the match (`MatchService.createQueued`); tickets for it
 * are taken as before.
 */
@Injectable()
export class MatchmakingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MatchmakingService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    private readonly repo: MatchmakingEntryRepository,
    private readonly matches: MatchService,
    private readonly roster: MatchRosterService,
    private readonly modeGate: ModeGateService,
    private readonly config: RemoteConfigService,
    private readonly rankConfig: RankConfigService,
    @Inject(forwardRef(() => PlayerRankStateService))
    private readonly rankStates: PlayerRankStateService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => SocketService))
    private readonly socket: SocketService,
    private readonly redis: RedisService,
    private readonly clock: ClockService,
    @Optional() private readonly ab?: AbService,
    @Optional() private readonly exposures?: AnalyticsExposureService,
    @Optional() private readonly exclusions?: AbExclusionsService,
    @Optional() private readonly identities?: MatchIdentityReader,
  ) {}

  onModuleInit(): void {
    this.matches.requireQueueForAuto((id) => this.reconcile(id));
    if (process.env.NODE_ENV !== 'test') {
      this.sweepTimer = setInterval(
        () => void this.sweep(),
        QUEUE_SWEEP_EVERY_MS,
      );
      this.sweepTimer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  // ── Player routes ─────────────────────────────────────────────────────

  /**
   * `POST /matchmaking/queue`: starts (or restarts) the search. The mode
   * gate answers 409 MODE_UNAVAILABLE / 503 MAINTENANCE (no penalty). A
   * Captain already matched into an open match gets that match back.
   */
  async enqueue(
    userId: string,
    body: EnqueueDto,
    lang: Language = Language.ENGLISH,
  ): Promise<QueueView> {
    if (!(QUEUE_MODES as readonly string[]).includes(body.mode)) {
      throw new BadRequestException({
        statusCode: 400,
        code: QUEUE_ERRORS.MODE_NOT_QUEUED,
        message: `${body.mode} has no matchmaking queue`,
      });
    }
    const current = await this.repo.findByUser(userId);
    if (current?.state === 'matched' && current.matchId) {
      const match = await this.matches.findById(String(current.matchId));
      if (match?.status === MatchStatus.OPEN) return this.view(userId);
      await this.reconcile(String(current.matchId));
    }
    await this.modeGate.assertCanStart(body.mode, 'auto', lang);
    const lobby = await this.config.get('lobby');
    const poolSize = lobby.modes[body.mode].new_player_pool_matches;
    const [mmr, played] = await Promise.all([
      this.mmrOf(userId),
      poolSize > 0
        ? this.matches.countStartedRanked(userId, poolSize)
        : Promise.resolve(0),
    ]);
    const queuedAt = this.clock.now();
    const { excluded: abExcluded, country: abCountry } =
      await this.queueTestExcluded(body.mode, userId, queuedAt);
    await this.repo.startSearch(userId, {
      mode: body.mode,
      mmr,
      pool: poolSize > 0 && played < poolSize ? 'new' : 'open',
      poolMatches: played,
      car: body.car ?? null,
      now: queuedAt,
      abExcluded,
      abCountry,
    });
    if (!abExcluded) {
      await this.exposeQueueTests(body.mode, userId, queuedAt, abCountry);
    }
    await this.runMatcher(body.mode);
    return this.view(userId);
  }

  /** `GET /matchmaking/queue`: heartbeat + state (poll about every 2 s). */
  async poll(userId: string): Promise<QueueView> {
    const entry = await this.repo.findByUser(userId);
    if (!entry) return this.idle(await this.timings());
    await this.repo.touch(userId, this.clock.now());
    if (entry.state === 'searching') await this.runMatcher(entry.mode);
    if (entry.state === 'matched' && entry.matchId) {
      const match = await this.matches.findById(String(entry.matchId));
      if (match?.status !== MatchStatus.OPEN) {
        await this.reconcile(String(entry.matchId));
      }
    }
    return this.view(userId);
  }

  /**
   * `DELETE /matchmaking/queue`: CANCEL SEARCH, PLY-05c LEAVE, PLY-03 OK,
   * PLY-06c LEAVE QUEUE. Never a penalty or cooldown (GMS R18/R37). A
   * matched Captain's match is cancelled and the others are re-queued.
   */
  async leave(userId: string): Promise<QueueView> {
    const entry = await this.repo.findByUser(userId);
    const t = await this.timings();
    if (!entry) return this.idle(t);
    await this.repo.remove(userId);
    if (entry.state === 'matched' && entry.matchId) {
      await this.matches.leaveQueued(String(entry.matchId), userId);
    }
    return this.idle(t);
  }

  // ── Matcher ───────────────────────────────────────────────────────────

  /**
   * Forms every match the mode's queue allows now (one replica at a time).
   * Returns the number of matches formed.
   */
  async runMatcher(mode: QueueMode): Promise<number> {
    const token = randomUUID();
    if (!(await this.redis.tryLock(matchLock(mode), token, 10_000))) return 0;
    let formed = 0;
    try {
      const now = this.clock.now();
      const lobby = await this.config.get('lobby');
      const t = await this.timings();
      const settings = lobby.modes[mode];
      const rows = (await this.repo.searching(mode)).filter(
        (r) => now.getTime() - r.lastSeenAt.getTime() <= t.silent_s * 1000,
      );
      // BF26 EX-005 (Ashish 2026-11-28): the mode queue's arm for the Riyadh
      // day each search started on (a search keeps it past midnight).
      const arms = this.ab ? await this.ab.queueResolver() : () => ({});
      const groups = formGroups(
        rows.map((r) => {
          const userId = String(r.userId);
          // EX-005 excluded searches (test / cheat-flagged) keep the live band.
          const band = r.abExcluded
            ? undefined
            : armBand(
                mode,
                settings,
                arms(mode, r.queuedAt, userId, r.abCountry ?? null),
              );
          return {
            userId,
            mmr: r.mmr,
            pool: r.pool,
            queuedAt: r.queuedAt.getTime(),
            ...(band ? { band } : {}),
          };
        }),
        {
          size: MODE_SIZE[mode]!,
          band: settings.mmr_band,
          widen: settings.mmr_band_widen,
          widenEveryMs: settings.mmr_band_widen_every_s * 1000,
          cap: settings.mmr_band_cap,
          botFillWaitMs: settings.bot_fill_wait_s * 1000,
          now: now.getTime(),
        },
      );
      for (const group of groups) {
        if (await this.formMatch(mode, group.userIds, group.aiFill, t)) {
          formed++;
        }
      }
    } catch (err) {
      this.logger.error(`matcher ${mode}: ${String(err)}`);
    } finally {
      await this.redis.unlock(matchLock(mode), token);
    }
    return formed;
  }

  /**
   * BF26 EX-005 exclusions (A/B Specs, Ashish 2026-11-28, Maulik §90): test
   * accounts and cheat-flagged Captains (BF16 `AbExclusionsService`) get the
   * live band and no exposure. The Captain's saved store country is read
   * while a queue test is live, saved on the entry, and decides the EG + MA
   * fence (outside it: no arm, so the live band and no exposure). Judged at
   * the search start, and only while a queue test has an unpaused arm for
   * the search. A read failure excludes (control).
   */
  private async queueTestExcluded(
    mode: QueueMode,
    userId: string,
    queuedAt: Date,
  ): Promise<{ excluded: boolean; country: string | null }> {
    if (!this.ab || !(await this.ab.queueLive())) {
      return { excluded: false, country: null };
    }
    try {
      const u = (await this.users.findLeanById(userId, {
        isTestAccount: 1,
        storeCountry: 1,
      })) as { isTestAccount?: boolean; storeCountry?: unknown } | null;
      const country = countryCodeOf(u?.storeCountry) ?? null;
      const arms = (await this.ab.queueResolver())(
        mode,
        queuedAt,
        userId,
        country,
      );
      if (!Object.values(arms).some((a) => !a.paused)) {
        return { excluded: false, country };
      }
      const excluded =
        u?.isTestAccount === true ||
        (this.exclusions
          ? await this.exclusions.cheatFlagged(userId, queuedAt)
          : false);
      return { excluded, country };
    } catch {
      return { excluded: true, country: null };
    }
  }

  /**
   * BF26 EX-005: EV-039 once per Captain per experiment at the search start
   * (A/B Specs: "first matchmaking search start in an assigned queue",
   * `queue_start`; the once-rule keeps the first). A paused test, an
   * excluded Captain and a registry read failure log nothing (control).
   */
  private async exposeQueueTests(
    mode: QueueMode,
    userId: string,
    queuedAt: Date,
    country: string | null,
  ) {
    if (!this.ab || !this.exposures) return;
    const arms = await this.ab.queueResolver();
    for (const [expId, a] of Object.entries(
      arms(mode, queuedAt, userId, country),
    )) {
      if (!a.paused) await this.exposures.exposeOnce(userId, expId, a.variant);
    }
  }

  private async formMatch(
    mode: QueueMode,
    userIds: string[],
    aiFill: number,
    t: MatchmakingConfig,
  ): Promise<boolean> {
    const id = new Types.ObjectId();
    const fusionSession = `mm-${mode}-${ulid(this.clock.now())}`;
    const claimed = await this.repo.claim(userIds, mode, id, fusionSession);
    if (claimed !== userIds.length) {
      await this.repo.unclaim(id);
      return false;
    }
    try {
      const anchor = await this.roster.human(userIds[0], 0);
      await this.matches.createQueued({
        id,
        mode,
        fusionSession,
        reserved: userIds,
        aiFill,
        botRank: anchor.rank,
        startWindowMs: t.start_window_s * 1000,
      });
    } catch (err) {
      this.logger.error(`form ${mode} match: ${String(err)}`);
      await this.repo.unclaim(id);
      return false;
    }
    await this.push(userIds);
    return true;
  }

  /**
   * After a queue-formed match starts or is cancelled (MatchService
   * listener, polls, sweep): started → the search is over; cancelled →
   * Captains who left or went silent are dropped, the others search again
   * with their original queue time (GMS R37, EL-R19).
   */
  async reconcile(matchId: string): Promise<void> {
    if (!Types.ObjectId.isValid(matchId)) return;
    const id = new Types.ObjectId(matchId);
    const [match, entries] = await Promise.all([
      this.matches.findById(matchId),
      this.repo.byMatch(id),
    ]);
    if (entries.length === 0 || match?.status === MatchStatus.OPEN) return;
    const t = await this.timings();
    // No match yet: it is still being formed (claim → lease bots → insert; a
    // new bot account takes a moment). Only a match that never appeared puts
    // its Captains back in the queue.
    if (
      !match &&
      this.clock.now().getTime() - id.getTimestamp().getTime() <
        t.forming_grace_s * 1000
    ) {
      return;
    }
    if (match && match.status !== MatchStatus.CANCELLED) {
      await this.repo.removeMany(entries.map((e) => e.userId));
      return;
    }
    const now = this.clock.now().getTime();
    const left = new Set(match?.queue?.left ?? []);
    const back = entries.filter(
      (e) =>
        !left.has(String(e.userId)) &&
        now - e.lastSeenAt.getTime() <= t.silent_s * 1000,
    );
    const drop = entries.filter((e) => !back.includes(e));
    await this.repo.removeMany(drop.map((e) => e.userId));
    await this.repo.requeue(
      back.map((e) => e.userId),
      id,
    );
    const users = [...back, ...drop].map((e) => String(e.userId));
    if (back.length > 0) await this.runMatcher(back[0].mode);
    await this.push(users);
  }

  /**
   * Every 2 s (one replica): silent searchers dropped (R31), switched-off
   * modes emptied (LC-R4, PLY-03), matched rows reconciled, matcher run.
   */
  async sweep(): Promise<void> {
    const token = randomUUID();
    if (!(await this.redis.tryLock(SWEEP_LOCK, token, QUEUE_SWEEP_EVERY_MS))) {
      return;
    }
    try {
      const now = this.clock.now();
      const t = await this.timings();
      await this.repo.dropSilent(new Date(now.getTime() - t.silent_s * 1000));
      for (const mode of QUEUE_MODES) {
        const code = await this.blockedCode(mode);
        if (code) {
          await this.push(await this.repo.removeMode(mode, code));
          continue;
        }
        await this.runMatcher(mode);
      }
      for (const matchId of await this.repo.matchedIds()) {
        await this.reconcile(String(matchId));
      }
    } catch (err) {
      this.logger.error(`queue sweep: ${String(err)}`);
    }
  }

  /** `MODE_UNAVAILABLE` / `MAINTENANCE` when new auto matches are refused. */
  private async blockedCode(mode: QueueMode): Promise<string | null> {
    try {
      await this.modeGate.assertCanStart(mode, 'auto');
      return null;
    } catch (err) {
      if (err instanceof HttpException) {
        const body = err.getResponse() as { code?: string };
        return body.code ?? QUEUE_ERRORS.MODE_UNAVAILABLE;
      }
      throw err;
    }
  }

  /**
   * The queue timings (Lobby Config #29, key `matchmaking`); the GDD values
   * when the key can't be read.
   */
  private async timings(): Promise<MatchmakingConfig> {
    try {
      return (await this.config.get('matchmaking')) ?? MATCHMAKING_DEFAULTS;
    } catch (err) {
      this.logger.warn(`matchmaking config: ${String(err)}`);
      return MATCHMAKING_DEFAULTS;
    }
  }

  /** What the client times by (Lobby Config #29): poll, silent drop, 'Search stopped'. */
  private static clientTimings(t: MatchmakingConfig): QueueView['timings'] {
    return {
      poll_s: t.poll_s,
      silent_s: t.silent_s,
      search_stopped_s: t.search_stopped_s,
    };
  }

  // ── Views ─────────────────────────────────────────────────────────────

  private idle(t: MatchmakingConfig = MATCHMAKING_DEFAULTS): QueueView {
    return {
      state: 'idle',
      mode: null,
      queued_at: null,
      server_time: this.clock.now().getTime(),
      fill: null,
      new_player_pool: null,
      requeued: false,
      match: null,
      removed: null,
      timings: MatchmakingService.clientTimings(t),
    };
  }

  async view(userId: string): Promise<QueueView> {
    const entry = await this.repo.findByUser(userId);
    const t = await this.timings();
    if (!entry) return this.idle(t);
    const lobby = await this.config.get('lobby');
    const poolSize = lobby.modes[entry.mode].new_player_pool_matches;
    let match: QueueView['match'] = null;
    if (entry.state === 'matched' && entry.matchId) {
      const row = await this.matches.findById(String(entry.matchId));
      if (row?.queue && row.status === MatchStatus.OPEN) {
        match = {
          match_id: String(row._id),
          fusion_session: entry.fusionSession ?? row.fusionSession ?? '',
          ai_fill: row.queue.bots.length,
          players: await this.players(row, userId),
        };
      }
    }
    const state =
      entry.state === 'matched' && !match ? 'searching' : entry.state;
    const size = MODE_SIZE[entry.mode]!;
    const searching =
      state === 'searching'
        ? await this.repo.countSearching(
            entry.mode,
            entry.pool,
            new Date(this.clock.now().getTime() - t.silent_s * 1000),
          )
        : 0;
    return {
      state,
      mode: entry.mode,
      queued_at: entry.queuedAt.getTime(),
      server_time: this.clock.now().getTime(),
      fill:
        state === 'searching'
          ? { in: Math.min(Math.max(1, searching), size - 1), of: size }
          : null,
      new_player_pool:
        entry.pool === 'new'
          ? { match: Math.min(entry.poolMatches + 1, poolSize), of: poolSize }
          : null,
      requeued: entry.requeued,
      match,
      removed:
        entry.state === 'removed'
          ? { code: entry.removedCode ?? QUEUE_ERRORS.MODE_UNAVAILABLE }
          : null,
      timings: MatchmakingService.clientTimings(t),
    };
  }

  /**
   * Rival-found / versus rows: humans in queue order, then the bots. A bot
   * looks like any Captain: the longest-waiting human's rank (RA #30) and
   * level, and its own shop-style plate (Game Modes #39, Number Plate #30).
   */
  private async players(
    match: MatchRow,
    me: string,
  ): Promise<QueuePlayerView[]> {
    const queue = match.queue!;
    const entries = await this.repo.byMatch(match._id);
    const cars = new Map(entries.map((e) => [String(e.userId), e.car]));
    // the cards' photo, frames and title (one inventory read for every seat; never throws)
    const ids = await this.identitiesOf([
      ...queue.reserved,
      ...queue.bots.map((b) => b.userId),
    ]);
    const humans = await Promise.all(
      queue.reserved.map(async (userId, i) => {
        const [row, user] = await Promise.all([
          this.roster.human(userId, i),
          this.users.findLeanById(userId, { level: 1 }),
        ]);
        return {
          player_id: row.player_id,
          display_name: row.display_name,
          level: user?.level ?? 1,
          rank: row.rank,
          car: cars.get(userId) ?? null,
          plate: null,
          you: userId === me,
          ...MatchmakingService.cardIdentity(ids.get(userId)),
        };
      }),
    );
    const botLevel = humans[0]?.level ?? 1;
    const bots = queue.bots.map((b) => ({
      player_id: b.playerId,
      display_name: b.displayName,
      level: botLevel,
      rank: queue.botRank,
      car: null,
      plate: b.plate ?? null,
      you: false,
      ...MatchmakingService.cardIdentity(ids.get(b.userId)),
    }));
    return [...humans, ...bots];
  }

  private async identitiesOf(
    userIds: string[],
  ): Promise<Map<string, StandingIdentity>> {
    if (!this.identities) return new Map();
    try {
      return await this.identities.read(userIds);
    } catch {
      return new Map();
    }
  }

  /** A card's identity fields (no read = the blank photo / frames, no title). */
  static cardIdentity(
    id: StandingIdentity | undefined,
  ): Pick<
    QueuePlayerView,
    'photo_id' | 'photo_frame_id' | 'name_frame_id' | 'title'
  > {
    const v = id ?? NO_IDENTITY;
    return {
      photo_id: v.photo_id,
      photo_frame_id: v.photo_frame_id,
      name_frame_id: v.name_frame_id,
      title: v.title ? { id: v.title.id, name: v.title.name } : null,
    };
  }

  private async push(userIds: string[]): Promise<void> {
    for (const userId of userIds) {
      try {
        this.socket.emitToUser(
          userId,
          QUEUE_SOCKET_EVENT,
          await this.view(userId),
        );
      } catch (err) {
        this.logger.warn(`queue push ${userId}: ${String(err)}`);
      }
    }
  }

  /** Ladder points from the current season's rank state (0 when none). */
  async mmrOf(userId: string): Promise<number> {
    try {
      const [state, config] = await Promise.all([
        this.rankStates.findByUserAndSeason(userId),
        this.rankConfig.getActive(),
      ]);
      if (!state) return 0;
      return ladderPoints(
        config.ladder,
        state.rank,
        state.subTier,
        state.rankXp,
      );
    } catch (err) {
      this.logger.warn(`MMR for ${userId}: ${String(err)}`);
      return 0;
    }
  }

  /** For tests and the bot-rank lookup. */
  entry(userId: string): Promise<QueueEntryRow | null> {
    return this.repo.findByUser(userId);
  }

  /** Account purge (`matchmaking` step): drops the Captain's queue row. */
  async deleteByUserId(userId: string): Promise<void> {
    await this.repo.removeMany([new Types.ObjectId(userId)]);
  }
}
