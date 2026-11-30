import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  GoneException,
  ServiceUnavailableException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { AchievementProgressService } from '@/modules/achievement-progress/achievement-progress.service';
import { AnalyticsExposureService } from '@/modules/analytics/analytics-exposure.service';
import { ServerAnalyticsService } from '@/modules/analytics/server-analytics.service';
import { Verdict } from '@/modules/anti-cheat/rules/types';
import { AntiCheatValidationService } from '@/modules/anti-cheat/validation.service';
import { ClockService } from '@/modules/clock/clock.service';
import { AbService, paramOf } from '@/modules/config/ab.service';
import { AB_GRAB_FREQUENCY_RANGE } from '@/modules/config/keys/ab.schema';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { CarGrabConfig } from '@/modules/config/keys/club.schema';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import {
  CLUB_ACCEPT_GRACE_MS,
  CLUB_INVITE_MS,
  CLUB_LAST_CHALLENGE_MS,
  CLUB_LAST_JOIN_MS,
  clubChallengeAllowed,
  clubGrabAllowed,
} from '@/modules/match/club-room-time';
import {
  MATCH_ERRORS,
  matchTick,
  MatchService,
} from '@/modules/match/match.service';
import {
  MatchRepository,
  MatchRow,
} from '@/modules/match/repositories/match.repository';
import type { MatchParticipant } from '@/modules/match/schemas/match.schema';
import type { TicketClaims } from '@/modules/match/types/match.types';
import { RedisService } from '@/modules/redis/redis.service';
import { AchievementRewardService } from '@/modules/reward-grant/achievement-reward.service';
import { ScoreConfigService } from '@/modules/score-config/score-config.service';
import type { ClubRewardRule } from '@/modules/score-config/types/reward-rules.types';
import { ScoringService } from '@/modules/scoring/scoring.service';
import { TelemetryService } from '@/modules/telemetry/telemetry.service';
import { UserService } from '@/modules/user/user.service';
import { WalletService } from '@/modules/wallet/wallet.service';
import { LedgerAsset, WalletSource } from '@/modules/wallet/types/wallet.type';
import {
  ClubSlotRepository,
  type ClubRoomKey,
} from '../repositories/club-slot.repository';
import type { ClubSlotResult, ClubSlotRow } from '../schemas/club-slot.schema';
import type { ClubCarDto } from './club-car.dto';
import { carHolder, OPEN, pruneCars } from './club-cars';
import {
  grabOrdinal,
  isGrabSlot,
  pickChallenge,
  rankChallenge,
  slotAt,
  slotTimes,
} from './club-schedule';
import {
  CLUB_ERRORS,
  CLUB_RC_CAP_KEY,
  CLUB_SETTLE_TIMEOUT_MS,
  type ClubAcceptView,
  type ClubCarView,
  type ClubLiveView,
  type ClubSessionView,
  type ClubSlotView,
  type ClubView,
} from './club.types';

/** DC-R9/R17 defaults when the Drift Club reward rule cannot be read. */
const DEFAULT_RULE: ClubRewardRule = {
  prizes_rc: [3, 2, 1],
  daily_cap_rc: 30,
  min_humans: 2,
  public_only: true,
  tie_policy: 'share_higher_skip_next',
};

/** Photos counted per ticket for the session summary (Redis, outlives a room). */
const PHOTO_TTL_MS = 3 * 60 * 60_000;
/** Engineering placeholder: one counted photo per 2 s (ACH-005 spam guard). */
const PHOTO_GAP_MS = 2_000;
const SLOT_LOCK_MS = 15_000;
/** Live standings are shared by the room for 1 s (every Captain polls). */
const LIVE_CACHE_S = 1;
/** The room's car keys outlive a visit by the room's life (Exit cleanup #28: a new room starts clean). */
const CARS_TTL_MS = 6 * 60 * 60_000;
/** One car action at a time per room: the first Enter the server receives wins (#38). */
const CARS_LOCK_MS = 2_000;
const CARS_LOCK_TRIES = 20;

/** BF26 EX-017 param: the Car Grab slot cadence (Lobby Config range 3–5). */
export const AB_GRAB_FREQUENCY_PARAM = 'club_car_grab.grab_slot_frequency';
/** In-process EV-039 dedupe: the room view is polled; the store keeps the once-rule. */
const EXPOSED_CACHE_MAX = 20_000;

/**
 * BF26 EX-017 unit (A/B Specs: "room (Drift Club room-day)"): the room on
 * the Riyadh day it opened, so a room keeps one cadence for its whole life.
 */
export function clubRoomDayUnit(room: string, dayKey: string): string {
  return `${room}:${dayKey}`;
}

interface ClubLiveRow {
  user_id: string;
  position: number;
  display_name: string;
  value: number;
  prize_rc: number;
}

interface Entrant {
  match: MatchRow;
  participant: MatchParticipant;
  userId: string;
}

/**
 * Drift Club rooms on the G01 pipeline (G04, DC-R8–R20).
 * - The room clock lives on the match record (`match.club`): free roam, then
 *   a challenge, cycling; every Nth slot may be a Car Grab (`club_car_grab`).
 * - A challenge is ranked by the server from each Captain's telemetry in the
 *   window, scored by the canonical scorer (CH-01 longest unbroken drift,
 *   CH-02 best single drift; the window clips drifts). Captains in the room at
 *   the end with a value > 0 place (user decision G04); top 3 win 3 / 2 / 1
 *   RC, ties share the higher prize (DC-R17).
 * - RC only in public rooms with ≥ 2 humans, × the Prosperity Index; the
 *   30 RC a Riyadh day cap counts RC paid, after the Index (DC-R9–R14,
 *   Drift Club #9, Tycoon #13, Lobby Config). No Base pay, EXP or LXP.
 */
@Injectable()
export class ClubService {
  private readonly logger = new Logger(ClubService.name);

  constructor(
    private readonly matches: MatchService,
    private readonly repo: MatchRepository,
    private readonly slots: ClubSlotRepository,
    private readonly telemetry: TelemetryService,
    private readonly scoring: ScoringService,
    private readonly config: RemoteConfigService,
    private readonly scoreConfig: ScoreConfigService,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achievementProgress: AchievementProgressService,
    @Inject(forwardRef(() => AchievementRewardService))
    private readonly achievementRewards: AchievementRewardService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly analytics: ServerAnalyticsService,
    private readonly redis: RedisService,
    private readonly clock: ClockService,
    private readonly validation: AntiCheatValidationService,
    @Optional() private readonly ab?: AbService,
    @Optional() private readonly exposures?: AnalyticsExposureService,
  ) {}

  private readonly exposed = new Set<string>();

  /**
   * `club_car_grab` as this room runs it: BF26 EX-017 may set the slot
   * cadence per public room-day (A/B Specs; private / custom rooms are
   * excluded and keep the live config). `arms` are the room's unpaused
   * room-unit tests (for EV-039); a registry read failure gives control.
   */
  private async grabFor(
    match: MatchRow,
  ): Promise<{ grab: CarGrabConfig; arms: Array<[string, string]> }> {
    const grab = await this.config.get('club_car_grab');
    if (!this.ab || match.roomKind !== 'auto' || !match.club) {
      return { grab, arms: [] };
    }
    const resolve = await this.ab.unitResolver('room');
    const assigned = resolve(
      clubRoomDayUnit(
        match.fusionSession!,
        this.clock.dayKey(match.club.epoch),
      ),
    );
    const arms = Object.entries(assigned)
      .filter(([, a]) => !a.paused)
      .map(([expId, a]): [string, string] => [expId, a.variant]);
    const freq = paramOf(assigned, AB_GRAB_FREQUENCY_PARAM);
    // Maulik §90: the cadence range is 3-5 (the registry refuses others; a
    // value outside it keeps the live cadence).
    const { min, max } = AB_GRAB_FREQUENCY_RANGE;
    const valid =
      typeof freq === 'number' &&
      Number.isInteger(freq) &&
      freq >= min &&
      freq <= max;
    return {
      grab: valid ? { ...grab, grab_slot_frequency: freq } : grab,
      arms,
    };
  }

  /**
   * EX-017 exposure (A/B Specs: "club room session start (EV-020)", rooms
   * with >= 4 players): once per Captain per experiment, at the first room
   * view while the room has `min_room_players` humans, the point where the
   * cadence can change what the Captain gets.
   */
  private exposeRoomTests(
    userId: string,
    arms: Array<[string, string]>,
    humans: number,
    grab: CarGrabConfig,
  ): void {
    if (!this.exposures || humans < grab.min_room_players) return;
    for (const [expId, variant] of arms) {
      const key = `${expId}:${userId}`;
      if (this.exposed.has(key)) continue;
      if (this.exposed.size >= EXPOSED_CACHE_MAX) this.exposed.clear();
      this.exposed.add(key);
      void this.exposures.exposeOnce(userId, expId, variant);
    }
  }

  // ── Room view ─────────────────────────────────────────────────────────

  /** `GET /matches/:id/club`: the room clock, the next slots and today's RC. */
  async view(claims: TicketClaims): Promise<ClubView> {
    const match = await this.requireClub(claims);
    const clock = match.club!;
    const room = match.fusionSession!;
    const now = this.clock.now();
    const [{ grab, arms }, lobby, rule, today] = await Promise.all([
      this.grabFor(match),
      this.config.get('lobby'),
      this.rule(),
      this.wallet.dailyCounter(CLUB_RC_CAP_KEY, claims.user_id),
    ]);
    const current = slotAt(clock, now);
    const slots: ClubSlotView[] = [];
    for (const k of [current, current + 1]) {
      slots.push(await this.slotView(match, k, now, claims.user_id));
    }
    const endsAt = clock.ends_at ?? null;
    const present = await this.present(clubRoomKey(match), now);
    const humans = present.length;
    this.exposeRoomTests(claims.user_id, arms, humans, grab);
    const players: ClubView['players'] = [];
    for (const e of present) {
      const u = await this.users
        .findLeanById(e.userId, { playerId: 1, firstName: 1 })
        .catch(() => null);
      players.push({
        user_id: e.userId,
        player_id: u?.playerId ?? '',
        display_name: u?.firstName ?? '',
        joined_at: e.participant.issuedAt.getTime(),
      });
    }
    return {
      room,
      public: match.roomKind === 'auto',
      // Stamped after the slot / player reads: the client's clock offset
      // must not include the server's own work.
      server_time: this.clock.now().getTime(),
      room_ends_at: endsAt?.getTime() ?? null,
      room_s: endsAt
        ? Math.round((endsAt.getTime() - clock.epoch.getTime()) / 1000)
        : lobby.club.room_min * 60,
      last_join_s: CLUB_LAST_JOIN_MS / 1000,
      last_challenge_s: CLUB_LAST_CHALLENGE_MS / 1000,
      invite_s: CLUB_INVITE_MS / 1000,
      epoch: clock.epoch.getTime(),
      started_at: match.startedAt?.getTime() ?? clock.epoch.getTime(),
      join_tick:
        match.participants.find((p) => p.ticketId === claims.ticket_id)
          ?.joinTick ?? 0,
      challenge_s: clock.challenge_s,
      roam_s: clock.roam_s,
      room_size: lobby.club.room_size,
      humans,
      prizes_rc: [...rule.prizes_rc],
      min_humans: rule.min_humans,
      grab: {
        slot_frequency: grab.grab_slot_frequency,
        announce_lead_s: grab.announce_lead_s,
        min_room_players: grab.min_room_players,
        winner_delay_enabled: grab.winner_delay_enabled,
      },
      rc: {
        today,
        cap: rule.daily_cap_rc,
        capped: today >= rule.daily_cap_rc,
      },
      slots,
      players,
    };
  }

  /**
   * One slot's kind, fixed at its announce time (a Car Grab needs the room
   * to qualify then, DC-R20/R21); before that a grab candidate shows `kind`
   * null. Challenge slots are fixed at once.
   */
  private async slotView(
    match: MatchRow,
    k: number,
    now: Date,
    userId: string,
  ): Promise<ClubSlotView> {
    const row = await this.decided(match, k, now);
    const t = slotTimes(match.club!, k);
    const { grab } = await this.grabFor(match);
    const candidate =
      match.roomKind === 'auto' && isGrabSlot(k, grab.grab_slot_frequency);
    const inviteAt = new Date(t.startsAt.getTime() - CLUB_INVITE_MS);
    const accepted = row ? taking(row) : [];
    return {
      slot: k,
      kind: row?.kind ?? null,
      challenge_id: row
        ? row.challengeId
        : pickChallenge(match.fusionSession!, k),
      car: row?.car ?? null,
      car_index: row?.carIndex ?? null,
      grab_candidate: candidate,
      announce_at: candidate
        ? t.startsAt.getTime() - grab.announce_lead_s * 1000
        : null,
      starts_at: t.startsAt.getTime(),
      ends_at: t.endsAt.getTime(),
      state: row?.state ?? null,
      invite_at: inviteAt.getTime(),
      invitable:
        match.roomKind === 'auto' &&
        row?.kind !== 'grab' &&
        clubChallengeAllowed(match.club!.ends_at, inviteAt),
      accepted: accepted.includes(userId),
      accepted_count: accepted.length,
    };
  }

  /** The stored slot, deciding its kind when its time has come; null before that. */
  private async decided(
    match: MatchRow,
    k: number,
    now: Date,
  ): Promise<ClubSlotRow | null> {
    const key = clubRoomKey(match);
    const room = key.room;
    const stored = await this.slots.find(key, k);
    if (stored) return stored;
    const t = slotTimes(match.club!, k);
    const { grab } = await this.grabFor(match);
    const candidate =
      match.roomKind === 'auto' && isGrabSlot(k, grab.grab_slot_frequency);
    const decideAt = candidate
      ? t.startsAt.getTime() - grab.announce_lead_s * 1000
      : Number.NEGATIVE_INFINITY;
    if (now.getTime() < decideAt) return null;

    const humans = (await this.present(key, now)).length;
    const windowOk =
      grab.active_window === null ||
      (now.getTime() >= Date.parse(grab.active_window.from) &&
        now.getTime() < Date.parse(grab.active_window.to));
    const isGrab =
      candidate &&
      grab.car_stack.length > 0 &&
      windowOk &&
      humans >= grab.min_room_players &&
      // Room Timer #61: no Car Grab starts in the room's last 5 min.
      clubGrabAllowed(match.club!.ends_at, t.startsAt);
    const ordinal = isGrab ? grabOrdinal(k, grab.grab_slot_frequency) : null;
    return this.slots.decide({
      room,
      epoch: key.epoch,
      slot: k,
      roomKind: match.roomKind,
      kind: isGrab ? 'grab' : 'challenge',
      challengeId: isGrab ? null : pickChallenge(room, k),
      car: isGrab ? grab.car_stack[ordinal! % grab.car_stack.length] : null,
      carIndex: isGrab ? ordinal! % grab.car_stack.length : null,
      startsAt: t.startsAt,
      endsAt: t.endsAt,
      humans,
    });
  }

  // ── Challenge result ──────────────────────────────────────────────────

  /**
   * `POST /matches/:id/club/slots/:slot` after the challenge ends: ranks and
   * pays it once (409 `CLUB_PENDING` while telemetry up to the end is still
   * arriving), then every call reads the stored result.
   */
  async settleSlot(claims: TicketClaims, k: number): Promise<ClubSlotView> {
    const match = await this.requireClub(claims);
    if (!Number.isInteger(k) || k < 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: CLUB_ERRORS.BAD_SLOT,
        message: 'Unknown slot',
      });
    }
    const t = slotTimes(match.club!, k);
    const now = this.clock.now();
    if (now < t.endsAt) {
      throw new ConflictException({
        statusCode: 409,
        code: CLUB_ERRORS.TOO_EARLY,
        message: 'The challenge has not ended yet',
        retry_after_ms: t.endsAt.getTime() - now.getTime(),
      });
    }
    let row = await this.decided(match, k, now);
    if (row && row.kind === 'challenge' && row.state === 'decided') {
      row = await this.settleOnce(row, now);
    }
    return this.resultView(row!, claims.user_id);
  }

  private async settleOnce(row: ClubSlotRow, now: Date): Promise<ClubSlotRow> {
    const lockKey = `club:slot:${row.room}:${row.epoch.getTime()}:${row.slot}`;
    const token = randomUUID();
    if (!(await this.redis.tryLock(lockKey, token, SLOT_LOCK_MS))) {
      throw this.pending(row, now);
    }
    try {
      const fresh = (await this.slots.find(row, row.slot))!;
      if (fresh.state !== 'decided') return fresh;
      return await this.computeAndClose(fresh, now);
    } finally {
      await this.redis.unlock(lockKey, token);
    }
  }

  private async computeAndClose(
    row: ClubSlotRow,
    now: Date,
  ): Promise<ClubSlotRow> {
    // #15–17 (MF9): only Captains who accepted the invite, stayed in the car
    // (#32) and were in the room at the end take part.
    const taken = new Set(taking(row));
    const entrants = (
      await this.entrants(row, row.startsAt, row.endsAt)
    ).filter((e) => taken.has(e.userId));
    if (entrants.length === 0) {
      // DC-R12: the room closed mid-challenge (or nobody accepted); nothing is paid.
      return (
        (await this.slots.close(row, row.slot, {
          state: 'cancelled',
          humans: 0,
          paid: false,
          entrants: [],
          results: [],
          settledAt: now,
        })) ?? (await this.slots.find(row, row.slot))!
      );
    }

    const { values, covered } = await this.measure(
      entrants,
      row.startsAt,
      row.endsAt,
      row.challengeId,
    );
    if (
      !covered &&
      now.getTime() < row.endsAt.getTime() + CLUB_SETTLE_TIMEOUT_MS
    ) {
      throw this.pending(row, now);
    }

    // Anti-cheat before any RC (AC-R1–R14 on each Captain's own telemetry):
    // a voided Captain does not place, so the others move up; a held one
    // places but is not paid.
    const verdicts = await this.verdicts(entrants);
    for (const v of values) {
      if (verdicts.get(v.key) === Verdict.VOID) v.value = 0;
    }

    const rule = await this.rule();
    // #17: ≥ 2 humans who accepted and took part.
    const humans = entrants.length;
    // DC-R14: private (custom) rooms never pay, whatever the rule says.
    const paid = row.roomKind === 'auto' && humans >= rule.min_humans;
    const ranked = rankChallenge(
      values.map(({ key, value }) => ({ key, value })),
      rule.prizes_rc,
    );
    const results: ClubSlotResult[] = [];
    for (const r of ranked) {
      const e = values.find((v) => v.key === r.key)!.e;
      const prize = paid ? r.prize : 0;
      const withheld = verdicts.get(r.key) === Verdict.HOLD;
      let granted = 0;
      let counted = 0;
      let capped = false;
      let index: number | null = null;
      if (prize > 0 && !withheld) {
        const grant = await this.wallet.grantCapped({
          userId: r.key,
          asset: LedgerAsset.RC,
          amount: prize,
          source: WalletSource.CLUB_CHALLENGE,
          idempotencyKey: clubGrantKey(row, row.slot, r.key),
          referenceType: 'club_slot',
          referenceId: `${row.room}:${row.epoch.getTime()}:${row.slot}`,
          capKey: CLUB_RC_CAP_KEY,
          cap: rule.daily_cap_rc,
          meta: {
            challenge_id: row.challengeId,
            position: r.position,
            match_id: String(e.match._id),
          },
        });
        granted = grant.granted;
        // Drift Club #9: the cap counts RC paid (after the Prosperity Index).
        counted = grant.counted;
        capped = grant.cut;
        index = grant.prosperityIndex;
      }
      results.push({
        user_id: r.key,
        match_id: String(e.match._id),
        slot: e.participant.slot,
        display_name: await this.nameOf(r.key),
        value: r.value,
        position: r.position,
        prize_rc: prize,
        granted_rc: granted,
        counted_rc: counted,
        prosperity_index: index,
        capped,
        withheld,
      });
    }

    const closed = await this.slots.close(row, row.slot, {
      state: 'settled',
      humans,
      paid,
      entrants: entrants.map((e) => e.userId),
      results,
      settledAt: now,
    });
    if (!closed) return (await this.slots.find(row, row.slot))!;
    // ACH-006 Win Micro Challenges: paid public challenges only, every 1st place.
    if (paid) {
      for (const r of results.filter((x) => x.position === 1 && !x.withheld)) {
        await this.countAchievement(
          r.user_id,
          { challengesWon: 1 },
          r.match_id,
        );
      }
    }
    for (const r of results.filter((x) => x.prize_rc > 0 && !x.withheld)) {
      this.analytics.emit({
        name: 'club_activity',
        userId: r.user_id,
        params: {
          action: 'challenge_win',
          challenge_id: row.challengeId ?? '',
          position: r.position,
          rc: r.granted_rc,
          room_type: row.roomKind === 'auto' ? 'matchmaking' : 'custom',
        },
      });
    }
    return closed;
  }

  /**
   * Each entrant's challenge value over [start, until), scored by the
   * canonical scorer from telemetry clipped to the window (CH-01 longest
   * unbroken drift in ms, CH-02 best single drift in points). `covered` is
   * false while some telemetry up to `until` has not arrived.
   */
  private async measure(
    entrants: Entrant[],
    start: Date,
    until: Date,
    challengeId: string | null,
  ): Promise<{
    values: { key: string; value: number; e: Entrant }[];
    covered: boolean;
  }> {
    const values: { key: string; value: number; e: Entrant }[] = [];
    let covered = true;
    for (const e of entrants) {
      const from = matchTick(e.match, start);
      const to = matchTick(e.match, until);
      const timeline = await this.telemetry.loadSamples(
        e.match._id,
        e.participant.slot,
        { from, to },
      );
      const ticks = timeline.samples.vx.length;
      if (timeline.tick_start + ticks < to) covered = false;
      const score = this.scoring.scoreBatches(
        ticks > 0
          ? [
              {
                tick_start: timeline.tick_start,
                tick_count: ticks,
                samples: timeline.samples,
              },
            ]
          : [],
        { version: e.match.config.scoring_v },
      );
      values.push({
        key: e.userId,
        value:
          challengeId === 'CH-01'
            ? score.stats.longest_drift_ms
            : score.stats.best_single_drift,
        e,
      });
    }
    return { values, covered };
  }

  /**
   * `GET /matches/:id/club/slots/:slot/live` during a challenge (HUD-13c):
   * the standings so far from the telemetry already uploaded (≈ 5 s behind),
   * with the prize each place would win. Display only; the result decides.
   * Only the slot running now (or next, in free roam) and earlier ones: a
   * later number would store a slot ahead of its time.
   */
  async live(claims: TicketClaims, k: number): Promise<ClubLiveView> {
    const match = await this.requireClub(claims);
    const room = match.fusionSession!;
    const now = this.clock.now();
    if (!Number.isInteger(k) || k < 0 || k > slotAt(match.club!, now)) {
      throw new BadRequestException({
        statusCode: 400,
        code: CLUB_ERRORS.BAD_SLOT,
        message: 'Unknown slot',
      });
    }
    const row = await this.decided(match, k, now);
    const t = slotTimes(match.club!, k);
    if (!row || row.kind !== 'challenge' || now < t.startsAt) {
      return { slot: k, challenge_id: row?.challengeId ?? null, rows: [] };
    }
    const key = clubRoomKey(match);
    const cacheKey = `club:live:${room}:${key.epoch.getTime()}:${k}`;
    const cached = await this.redis.get(cacheKey);
    let rows: ClubLiveRow[];
    if (cached) {
      rows = JSON.parse(cached) as ClubLiveRow[];
    } else {
      const until = now < t.endsAt ? now : t.endsAt;
      const taken = new Set(taking(row));
      const entrants = (await this.entrants(key, until, until)).filter((e) =>
        taken.has(e.userId),
      );
      const { values } = await this.measure(
        entrants,
        t.startsAt,
        until,
        row.challengeId,
      );
      const rule = await this.rule();
      const paid =
        match.roomKind === 'auto' && entrants.length >= rule.min_humans;
      rows = [];
      for (const r of rankChallenge(
        values.map(({ key, value }) => ({ key, value })),
        rule.prizes_rc,
      )) {
        rows.push({
          user_id: r.key,
          position: r.position,
          display_name: await this.nameOf(r.key),
          value: r.value,
          prize_rc: paid ? r.prize : 0,
        });
      }
      await this.redis.set(cacheKey, rows, LIVE_CACHE_S);
    }
    return {
      slot: k,
      challenge_id: row.challengeId,
      rows: rows.map(({ user_id, ...r }) => ({
        ...r,
        me: user_id === claims.user_id,
      })),
    };
  }

  /**
   * Each entrant's anti-cheat verdict from their own telemetry; the rules
   * that compare Captains need the whole room and run when it ends. One at a
   * time (each writes its record's validation). A failed check holds the
   * prize rather than paying unchecked RC.
   */
  private async verdicts(entrants: Entrant[]): Promise<Map<string, Verdict>> {
    const out = new Map<string, Verdict>();
    for (const e of entrants) {
      try {
        const v = await this.validation.validateMatch(String(e.match._id), [
          e.participant.ticketId,
        ]);
        out.set(e.userId, v.participants[0]?.verdict ?? Verdict.NONE);
      } catch (err) {
        this.logger.error(
          `club anti-cheat ${String(e.match._id)} ${e.participant.ticketId}: ${String(err)}`,
        );
        out.set(e.userId, Verdict.HOLD);
      }
    }
    return out;
  }

  private pending(row: ClubSlotRow, now: Date): ConflictException {
    return new ConflictException({
      statusCode: 409,
      code: CLUB_ERRORS.PENDING,
      message: 'Waiting for telemetry up to the challenge end',
      retry_after_ms: Math.max(
        250,
        Math.min(
          1_000,
          row.endsAt.getTime() + CLUB_SETTLE_TIMEOUT_MS - now.getTime(),
        ),
      ),
    });
  }

  private async resultView(
    row: ClubSlotRow,
    userId: string,
  ): Promise<ClubSlotView> {
    const rule = await this.rule();
    const today = await this.wallet.dailyCounter(CLUB_RC_CAP_KEY, userId);
    const mine = row.results.find((r) => r.user_id === userId) ?? null;
    return {
      slot: row.slot,
      kind: row.kind,
      challenge_id: row.challengeId,
      car: row.car,
      car_index: row.carIndex,
      grab_candidate: row.kind === 'grab',
      announce_at: null,
      starts_at: row.startsAt.getTime(),
      ends_at: row.endsAt.getTime(),
      state: row.state,
      invite_at: row.startsAt.getTime() - CLUB_INVITE_MS,
      invitable: row.kind === 'challenge' && row.roomKind === 'auto',
      accepted: taking(row).includes(userId),
      accepted_count: taking(row).length,
      result: {
        paid: row.paid,
        humans: row.humans,
        entered: row.entrants.includes(userId),
        rows: row.results.map((r) => ({
          position: r.position,
          display_name: r.display_name,
          value: r.value,
          prize_rc: r.prize_rc,
          granted_rc: r.granted_rc,
          me: r.user_id === userId,
        })),
        me: mine
          ? {
              position: mine.position,
              value: mine.value,
              prize_rc: mine.prize_rc,
              granted_rc: mine.granted_rc,
              capped: mine.capped,
              withheld: mine.withheld ?? false,
            }
          : null,
        rc: {
          today,
          cap: rule.daily_cap_rc,
          capped: today >= rule.daily_cap_rc,
        },
      },
    };
  }

  // ── Challenge invite (Drift Club #15–17, #50–53) ──────────────────────

  /**
   * `POST /matches/:id/club/slots/:slot/accept`: ACCEPT on the 10 s LIVE
   * CHALLENGE invite (HUD-13v). Public (Auto) rooms only; a driver in the
   * room on this ticket, inside the invite window (+ a 2 s network grace);
   * never in the room's last 3 min (#62). Passengers get no invite (#15).
   * X or no answer needs no call: not accepted = not in that challenge.
   */
  async accept(claims: TicketClaims, k: number): Promise<ClubAcceptView> {
    const match = await this.requireClub(claims);
    if (!Number.isInteger(k) || k < 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: CLUB_ERRORS.BAD_SLOT,
        message: 'Unknown slot',
      });
    }
    const now = this.clock.now();
    const t = slotTimes(match.club!, k);
    const inviteAt = t.startsAt.getTime() - CLUB_INVITE_MS;
    const closed = (message: string): never => {
      throw new ConflictException({
        statusCode: 409,
        code: CLUB_ERRORS.INVITE_CLOSED,
        message,
      });
    };
    if (match.roomKind !== 'auto') closed('Private rooms start on the Host');
    if (
      now.getTime() < inviteAt ||
      now.getTime() >= t.startsAt.getTime() + CLUB_ACCEPT_GRACE_MS
    ) {
      closed('The invite is not open');
    }
    if (!clubChallengeAllowed(match.club!.ends_at, new Date(inviteAt))) {
      closed('ROOM ENDS SOON');
    }
    const roomKey = clubRoomKey(match);
    const { visits, players } = await this.carVisits(roomKey);
    const me = players.get(claims.user_id);
    if (me === undefined || visits.get(me) !== claims.ticket_id) {
      throw new GoneException({
        statusCode: 410,
        code: MATCH_ERRORS.LEFT,
        message: 'You already left this room',
      });
    }
    const cars =
      (await this.redis.hgetall(
        `club:cars:${roomKey.room}:${roomKey.epoch.getTime()}`,
      )) ?? {};
    const seats = pruneCars(cars, visits);
    if (
      Object.entries(seats).some(([f, v]) => f.startsWith('p:') && v === me)
    ) {
      throw new ConflictException({
        statusCode: 409,
        code: CLUB_ERRORS.INVITE_DRIVERS_ONLY,
        message: 'Passengers are not in the challenge',
      });
    }
    const row = await this.decided(match, k, now);
    if (!row || row.kind !== 'challenge') closed('No challenge in this slot');
    const after = await this.slots.accept(roomKey, k, claims.user_id);
    if (!after) closed('The challenge has ended');
    return {
      slot: k,
      accepted: true,
      accepted_count: taking(after!).length,
      starts_at: t.startsAt.getTime(),
    };
  }

  /** #32: getting out of the car during the invite or the challenge leaves it (no prize). */
  private async leaveChallenge(match: MatchRow, userId: string): Promise<void> {
    if (match.roomKind !== 'auto') return;
    const now = this.clock.now();
    const k = slotAt(match.club!, now);
    const t = slotTimes(match.club!, k);
    if (
      now.getTime() < t.startsAt.getTime() - CLUB_INVITE_MS ||
      now >= t.endsAt
    ) {
      return;
    }
    await this.slots.withdraw(clubRoomKey(match), k, userId);
  }

  // ── Photo mode ────────────────────────────────────────────────────────

  /**
   * `POST /matches/:id/club/photo` when a photo is saved (HUD-16): counts
   * ACH-005 Photo snaps in public rooms (Achievements R3). Nothing else.
   */
  async photo(
    claims: TicketClaims,
  ): Promise<{ counted: boolean; session_photos: number }> {
    const match = await this.requireClub(claims);
    const sessionKey = `club:photos:${claims.ticket_id}`;
    const gate = await this.redis.tryLock(
      `club:photo:gap:${claims.user_id}`,
      '1',
      PHOTO_GAP_MS,
    );
    if (!gate) {
      const n = Number((await this.redis.get(sessionKey)) ?? 0);
      return { counted: false, session_photos: n };
    }
    const n = await this.redis.incr(sessionKey);
    await this.redis.pexpire(sessionKey, PHOTO_TTL_MS);
    if (match.roomKind === 'auto' && match.progression) {
      await this.countAchievement(
        claims.user_id,
        { photoSnaps: 1 },
        String(match._id),
      );
    }
    return { counted: true, session_photos: n };
  }

  // ── Exit / Enter car (Drift Club Rules #22–25, #30–38) ────────────────

  /**
   * `POST /matches/:id/club/car`: the server confirms every Exit and Enter
   * (#38); the client moves the character only on its answer.
   * - A Captain holds one key, the last car claimed (#24); their own car's
   *   key is theirs when they join. Cars and holders go by Player ID. A Car Grab spawn car starts open (#22).
   * - Enter: the driver seat of a car whose key the Captain holds, or of an
   *   open car (claiming it opens the car they held before); two Captains at
   *   once: the first the server receives wins.
   * - Ride (#39–47): `passenger: true` takes the passenger seat of a car that
   *   has a driver (one per car); no key changes hands, the driver cannot
   *   refuse, and a driver who exits leaves the passenger in the car.
   * - Lock / Unlock (#25, #36): the key holder closes or opens the held car;
   *   Unlock gives the key up (anyone may claim the car), Lock claims an open car.
   * - Exit: always confirmed; it frees the driver seat. Entering another car
   *   frees a seat left without an Exit call (one seat per Captain).
   * - A Captain who left, or came back on a new ticket, keeps no key and no
   *   seat: a car they held opens again and their own car is theirs again
   *   (#22, #26–28). Checked on every action, so every way out is covered.
   * - Only a Captain in the room on this ticket acts (410 `MATCH_LEFT`).
   */
  async car(claims: TicketClaims, dto: ClubCarDto): Promise<ClubCarView> {
    const match = await this.requireClub(claims);
    const room = match.fusionSession!;
    const roomKey = clubRoomKey(match);
    const { visits, players } = await this.carVisits(roomKey);
    const me = players.get(claims.user_id);
    if (me === undefined || visits.get(me) !== claims.ticket_id) {
      throw new GoneException({
        statusCode: 410,
        code: MATCH_ERRORS.LEFT,
        message: 'You already left this room',
      });
    }
    await this.requireCar(roomKey, visits, dto.car);
    const key = `club:cars:${room}:${roomKey.epoch.getTime()}`;
    const lock = `club:cars:lock:${room}:${roomKey.epoch.getTime()}`;
    const token = randomUUID();
    let held = false;
    for (let i = 0; i < CARS_LOCK_TRIES && !held; i++) {
      held = await this.redis.tryLock(lock, token, CARS_LOCK_MS);
      if (!held) await new Promise((r) => setTimeout(r, 25));
    }
    if (!held) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: CLUB_ERRORS.PENDING,
        message: 'The room is busy; try again',
      });
    }
    try {
      const f = (await this.redis.hgetall(key)) ?? {};
      // Captains who left or came back hold no key and no seat (#27, #28).
      const cur = pruneCars(f, visits);
      const holder = carHolder(cur, dto.car);
      const driver = cur[`d:${dto.car}`] ?? '';
      let released: string | null = null;
      const claim = (): void => {
        const prev = cur[`k:${me}`] ?? `home:${me}`;
        if (prev !== dto.car && carHolder(cur, prev) === me) {
          cur[`c:${prev}`] = OPEN;
          released = prev;
        }
        cur[`c:${dto.car}`] = me;
        cur[`k:${me}`] = dto.car;
      };
      // One seat per Captain: a seat left without an Exit call frees.
      const freeSeats = (): void => {
        for (const field of Object.keys(cur)) {
          const kind = field.slice(0, 2);
          if ((kind === 'd:' || kind === 'p:') && cur[field] === me)
            delete cur[field];
        }
      };
      switch (dto.action) {
        case 'enter':
          if (dto.passenger) {
            // Ride (#39–40): a car with a driver, one passenger; locks and
            // keys do not apply and the driver cannot refuse.
            if (!driver || driver === me)
              this.carRefused(
                CLUB_ERRORS.NO_DRIVER,
                'Nobody is driving this car',
              );
            const seated = cur[`p:${dto.car}`] ?? '';
            if (seated && seated !== me)
              this.carRefused(
                CLUB_ERRORS.SEAT_TAKEN,
                'The passenger seat is taken',
              );
            freeSeats();
            cur[`p:${dto.car}`] = me;
            break;
          }
          if (driver && driver !== me)
            this.carRefused(
              CLUB_ERRORS.CAR_TAKEN,
              'Someone is driving this car',
            );
          if (holder === OPEN) claim();
          else if (holder !== me)
            this.carRefused(CLUB_ERRORS.CAR_LOCKED, 'This car is locked');
          freeSeats();
          cur[`d:${dto.car}`] = me;
          break;
        case 'exit':
          // A driver who exits leaves the passenger in the car (#45).
          if (driver === me) delete cur[`d:${dto.car}`];
          if (cur[`p:${dto.car}`] === me) delete cur[`p:${dto.car}`];
          break;
        case 'lock':
          if (holder === OPEN) {
            if (driver && driver !== me)
              this.carRefused(
                CLUB_ERRORS.CAR_TAKEN,
                'Someone is driving this car',
              );
            claim();
          } else if (holder !== me)
            this.carRefused(
              CLUB_ERRORS.CAR_NOT_HELD,
              'You do not hold this key',
            );
          break;
        case 'unlock':
          if (holder !== me)
            this.carRefused(
              CLUB_ERRORS.CAR_NOT_HELD,
              'You do not hold this key',
            );
          cur[`c:${dto.car}`] = OPEN;
          delete cur[`k:${me}`];
          break;
      }
      const set: Record<string, string> = {};
      for (const [field, value] of Object.entries(cur)) {
        if (f[field] !== value) set[field] = value;
      }
      const del = Object.keys(f).filter((field) => !(field in cur));
      if (Object.keys(set).length) await this.redis.hset(key, set);
      if (del.length) await this.redis.hdel(key, ...del);
      await this.redis.pexpire(key, CARS_TTL_MS);
      if (dto.action === 'exit' || (dto.action === 'enter' && dto.passenger)) {
        await this.leaveChallenge(match, claims.user_id);
      }
      const after = carHolder(cur, dto.car);
      return {
        car: dto.car,
        action: dto.action,
        holder: after === OPEN ? '' : after,
        driver: cur[`d:${dto.car}`] ?? '',
        passenger: cur[`p:${dto.car}`] ?? '',
        released,
      };
    } finally {
      await this.redis.unlock(lock, token);
    }
  }

  /** A car of this room: a present Captain's own car, or a decided Car Grab slot's spawn car. */
  private async requireCar(
    room: ClubRoomKey,
    visits: ReadonlyMap<string, string>,
    car: string,
  ): Promise<void> {
    if (car.startsWith('home:')) {
      if (visits.has(car.slice(5))) return;
    } else {
      const row = await this.slots.find(room, Number(car.slice(5)));
      if (row?.kind === 'grab') return;
    }
    throw new BadRequestException({
      statusCode: 400,
      code: CLUB_ERRORS.CAR_UNKNOWN,
      message: 'No such car in this room',
    });
  }

  /**
   * The Captains in the room now by Player ID (what the car keys carry):
   * `visits` Player ID → ticket id, `players` user id → Player ID.
   */
  private async carVisits(room: ClubRoomKey): Promise<{
    visits: Map<string, string>;
    players: Map<string, string>;
  }> {
    // still in: one who left this very instant counts for a challenge end, not here
    const present = (await this.present(room, this.clock.now())).filter(
      (e) => e.participant.exit === null,
    );
    const ids = await this.users.findIdentityByIds(
      present.map((e) => e.userId),
    );
    const players = new Map(ids.map((u) => [u.userId, u.playerId || u.userId]));
    const visits = new Map<string, string>();
    for (const e of present) {
      const p = players.get(e.userId) ?? e.userId;
      players.set(e.userId, p);
      visits.set(p, e.participant.ticketId);
    }
    return { visits, players };
  }

  private carRefused(code: string, message: string): never {
    throw new ConflictException({ statusCode: 409, code, message });
  }

  // ── Session summary (PST-12, used by settlement) ──────────────────────

  /**
   * What one room visit earned: the challenges played in it (in the room at
   * their end), places, RC paid and today's total against the cap.
   */
  async session(
    match: MatchRow,
    p: MatchParticipant,
    until: Date,
  ): Promise<{ view: ClubSessionView; paidWins: number }> {
    const userId = String(p.userId);
    const rule = await this.rule();
    const played =
      match.fusionSession && match.club
        ? await this.slots.playedIn(
            clubRoomKey(match),
            userId,
            p.issuedAt,
            until,
          )
        : [];
    let won = 0;
    let paidWins = 0;
    let second = 0;
    let third = 0;
    let counted = 0;
    let granted = 0;
    let index: number | null = null;
    for (const row of played) {
      const mine = row.results.find((r) => r.user_id === userId);
      if (!mine) continue;
      if (mine.position === 1) won++;
      // ACH-006 counted only paid, unheld wins (computeAndClose)
      if (mine.position === 1 && row.paid && !mine.withheld) paidWins++;
      else if (mine.position === 2) second++;
      else if (mine.position === 3) third++;
      counted += mine.counted_rc ?? 0;
      granted += mine.granted_rc;
      if (
        mine.prosperity_index !== null &&
        mine.prosperity_index !== undefined
      ) {
        index = mine.prosperity_index;
      }
    }
    const today = await this.wallet.dailyCounter(CLUB_RC_CAP_KEY, userId);
    const photos = Number(
      (await this.redis.get(`club:photos:${p.ticketId}`)) ?? 0,
    );
    const view: ClubSessionView = {
      public: match.roomKind === 'auto',
      challenges_played: played.length,
      won,
      second,
      third,
      rc_counted: counted,
      rc_granted: granted,
      prosperity_index: index ?? 1,
      rc_before: Math.max(0, today - counted),
      rc_today: today,
      cap: rule.daily_cap_rc,
      time_s: Math.max(
        0,
        Math.floor((until.getTime() - p.issuedAt.getTime()) / 1000),
      ),
      photos,
      // #63: the visit ran to the room's end (PST-12b ROOM TIME ENDED).
      room_ended:
        !!match.club?.ends_at &&
        until.getTime() >= match.club.ends_at.getTime(),
    };
    return { view, paidWins };
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  private async requireClub(claims: TicketClaims): Promise<MatchRow> {
    const match = await this.matches.requireMatch(claims.match_id);
    this.matches.requireParticipant(match, claims);
    if (
      match.mode !== GameModeCode.DRIFT_CLUB ||
      !match.club ||
      !match.fusionSession
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: CLUB_ERRORS.NOT_CLUB,
        message: 'Not a Drift Club room',
      });
    }
    return match;
  }

  /** Human Captains in the room at `at` (every record of the room), one per user. */
  private async present(key: ClubRoomKey, at: Date): Promise<Entrant[]> {
    return this.entrants(key, at, at);
  }

  /**
   * Captains in the room at `end` (joined before it, not left before it).
   * Only this room's records: an older room under the same Fusion session
   * name that never ended has another epoch.
   */
  private async entrants(
    key: ClubRoomKey,
    start: Date,
    end: Date,
  ): Promise<Entrant[]> {
    const records = (
      await this.repo.findClubRoom(key.room, start, new Date(end.getTime() + 1))
    ).filter((m) => m.club?.epoch.getTime() === key.epoch.getTime());
    const byUser = new Map<string, Entrant>();
    for (const match of records) {
      for (const p of match.participants) {
        const inAtEnd =
          p.issuedAt.getTime() <= end.getTime() &&
          (p.exit === null ||
            (p.exitAt !== null && p.exitAt.getTime() >= end.getTime()));
        if (!inAtEnd) continue;
        const userId = String(p.userId);
        const prev = byUser.get(userId);
        if (!prev || prev.participant.issuedAt < p.issuedAt) {
          byUser.set(userId, { match, participant: p, userId });
        }
      }
    }
    return [...byUser.values()];
  }

  private async countAchievement(
    userId: string,
    count: { challengesWon?: number; photoSnaps?: number },
    matchId: string,
  ): Promise<void> {
    try {
      const detail = await this.achievementProgress.recordServerMatchDetailed(
        userId,
        { mode: 'drift_club', ...count },
      );
      const defs = await this.achievementRewards.defs();
      for (const def of defs.achievements) {
        const total = detail[def.task_key]?.after;
        if (total === undefined || def.mode !== 'drift_club') continue;
        await this.achievementRewards.grantForTotal(userId, def.id, total, {
          matchId,
        });
      }
    } catch (err) {
      this.logger.error(
        `club achievement ${JSON.stringify(count)} for ${userId}: ${String(err)}`,
      );
    }
  }

  private async rule(): Promise<ClubRewardRule> {
    try {
      const rules = await this.scoreConfig.getRewardRules(
        GameModeCode.DRIFT_CLUB,
      );
      return rules?.club ?? DEFAULT_RULE;
    } catch {
      return DEFAULT_RULE;
    }
  }

  private async nameOf(userId: string): Promise<string> {
    const user = await this.users
      .findLeanById(userId, { firstName: 1 })
      .catch(() => null);
    return user?.firstName ?? '';
  }
}

/** #15/#32: Captains who accepted a challenge and have not left the car since. */
function taking(row: ClubSlotRow): string[] {
  const out = new Set(row.withdrawn ?? []);
  return (row.accepted ?? []).filter((u) => !out.has(u));
}

/** The room a Drift Club record belongs to: Fusion session + room clock epoch. */
export function clubRoomKey(match: MatchRow): ClubRoomKey {
  return { room: match.fusionSession!, epoch: match.club!.epoch };
}

/** Ledger idempotency key of one challenge prize. */
export function clubGrantKey(
  key: ClubRoomKey,
  slot: number,
  userId: string,
): string {
  return `club:${key.room}:${key.epoch.getTime()}:${slot}:${userId}:rc`;
}
