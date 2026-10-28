import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { AchievementProgressService } from '@/modules/achievement-progress/achievement-progress.service';
import { ServerAnalyticsService } from '@/modules/analytics/server-analytics.service';
import { Verdict } from '@/modules/anti-cheat/rules/types';
import { AntiCheatValidationService } from '@/modules/anti-cheat/validation.service';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { matchTick, MatchService } from '@/modules/match/match.service';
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
 * - RC only in public rooms with ≥ 2 humans, 30 base RC a Riyadh day, × the
 *   Prosperity Index (DC-R9–R14, Lobby Config). No Base pay, EXP or LXP.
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
  ) {}

  // ── Room view ─────────────────────────────────────────────────────────

  /** `GET /matches/:id/club`: the room clock, the next slots and today's RC. */
  async view(claims: TicketClaims): Promise<ClubView> {
    const match = await this.requireClub(claims);
    const clock = match.club!;
    const room = match.fusionSession!;
    const now = this.clock.now();
    const [grab, lobby, rule, today] = await Promise.all([
      this.config.get('club_car_grab'),
      this.config.get('lobby'),
      this.rule(),
      this.wallet.dailyCounter(CLUB_RC_CAP_KEY, claims.user_id),
    ]);
    const current = slotAt(clock, now);
    const slots: ClubSlotView[] = [];
    for (const k of [current, current + 1]) {
      slots.push(await this.slotView(match, k, now));
    }
    const humans = (await this.present(clubRoomKey(match), now)).length;
    return {
      room,
      public: match.roomKind === 'auto',
      server_time: now.getTime(),
      epoch: clock.epoch.getTime(),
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
  ): Promise<ClubSlotView> {
    const row = await this.decided(match, k, now);
    const t = slotTimes(match.club!, k);
    const grab = await this.config.get('club_car_grab');
    const candidate =
      match.roomKind === 'auto' && isGrabSlot(k, grab.grab_slot_frequency);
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
    const grab = await this.config.get('club_car_grab');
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
      humans >= grab.min_room_players;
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
    const entrants = await this.entrants(row, row.startsAt, row.endsAt);
    if (entrants.length === 0) {
      // DC-R12: the room closed mid-challenge; nothing is paid.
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

    const values: { key: string; value: number; e: Entrant }[] = [];
    let covered = true;
    for (const e of entrants) {
      const from = matchTick(e.match, row.startsAt);
      const to = matchTick(e.match, row.endsAt);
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
          row.challengeId === 'CH-01'
            ? score.stats.longest_drift_ms
            : score.stats.best_single_drift,
        e,
      });
    }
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
        counted = grant.base;
        capped = grant.base < prize;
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
