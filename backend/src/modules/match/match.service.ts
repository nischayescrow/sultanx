import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ulid } from '@/common/ids/ulid';
import { ClockService } from '@/modules/clock/clock.service';
import {
  ModeGateService,
  availabilityOf,
  botFillWaitOf,
} from '@/modules/config/mode-gate.service';
import type { LobbyConfig } from '@/modules/config/keys/lobby.schema';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { PlaySessionService } from '@/modules/play-session/play-session.service';
import { TICK_HZ, TICK_MS } from '@/modules/scoring/scoring.types';
import { BotService } from '@/modules/bot/bot.service';
import {
  BATCH_MAX_TICKS,
  DEADLINE_AFTER_END_MS,
  ELIMINATION_WINDOWS,
  FINISH_EARLY_SLACK_MS,
  MODE_DURATION_S,
  MODE_SIZE,
  OBSERVE_HZ,
  OPEN_ENDED_MAX_MS,
  REJOIN_WINDOW_MS,
  RIVAL_SILENT_MS,
  SILENT_RIVAL_END_GRACE_MS,
  START_WINDOW_MS,
  TICKET_AFTER_END_MS,
} from './match.constants';
import { clubClosedToJoin, clubRoomEndsAt } from './club-room-time';
import { MatchConfigService } from './match-config.service';
import { MatchDeadlineScheduler } from './match-deadline.scheduler';
import { MatchRosterService } from './match-roster.service';
import { TicketService } from './ticket.service';
import { MatchRepository, MatchRow } from './repositories/match.repository';
import type { MatchParticipant } from './schemas/match.schema';
import {
  TicketRequestDto,
  ticketRequestErrors,
} from './dto/ticket-request.dto';
import type { FinishMatchDto } from './dto/finish-match.dto';
import {
  ClubRoomInfo,
  FinishResponse,
  MatchCancelReason,
  MatchMode,
  MatchBotSlot,
  MatchParticipantView,
  MatchQueueInfo,
  MatchResultView,
  MatchStatus,
  ParticipantExit,
  QueuedBot,
  RankRef,
  RejoinResponse,
  RosterEntry,
  StartResponse,
  TicketClaims,
  TicketResponse,
} from './types/match.types';

const CAS_ATTEMPTS = 8;

type MatchEndedHandler = (matchId: string) => Promise<void>;

/**
 * G05: the Custom Room module checks a `room_kind: custom` ticket (the
 * Captain is in that room, the Host pressed Start) and hears which match the
 * room's session became.
 */
export interface CustomRoomTicketGate {
  assertTicket(userId: string, body: TicketRequestDto): Promise<void>;
  matchLinked(body: TicketRequestDto, matchId: string): Promise<void>;
  /** Drift Club #59: a Custom Drift Club room's end, pinned at the Host's Start. */
  clubEndsAt(body: TicketRequestDto): Promise<Date | null>;
}
type ParticipantLeftHandler = (
  matchId: string,
  ticketId: string,
) => Promise<void>;

export const MATCH_ERRORS = {
  FULL: 'MATCH_FULL',
  STARTED: 'MATCH_STARTED',
  MISMATCH: 'MATCH_MISMATCH',
  LEFT: 'MATCH_LEFT',
  ENDED: 'MATCH_ENDED',
  CANCELLED: 'MATCH_CANCELLED',
  BUSY: 'MATCH_BUSY',
  NOT_FOUND: 'MATCH_NOT_FOUND',
  TICKET_REVOKED: 'TICKET_REVOKED',
  PLAY_SESSION_INVALID: 'PLAY_SESSION_INVALID',
  REQUEST_INVALID: 'TICKET_REQUEST_INVALID',
  AI_FILL_NOT_ALLOWED: 'AI_FILL_NOT_ALLOWED',
  AI_FILL_TOO_EARLY: 'AI_FILL_TOO_EARLY',
  AI_FILL_TOO_MANY: 'AI_FILL_TOO_MANY',
  REJOIN_WINDOW_CLOSED: 'REJOIN_WINDOW_CLOSED',
  QUEUE_REQUIRED: 'QUEUE_REQUIRED',
  NOT_RESERVED: 'MATCH_NOT_RESERVED',
  /** Drift Club #61/#65: the room takes no new Captains in its last 5 min. */
  CLUB_ROOM_ENDING: 'CLUB_ROOM_ENDING',
} as const;

/**
 * Engineering placeholder (not a GDD rule): a match formed by the queue that
 * has not started within the start window after formation (rival found,
 * versus, countdown, race scene load) is cancelled and its Captains are
 * re-queued. Same window as a ticket-created match: the race scene's load can
 * take most of a minute on a slow device, and the master's start call already
 * cancels at once when a reserved Captain never arrived.
 */
export const QUEUE_START_WINDOW_MS = START_WINDOW_MS;

/** Input for a match formed by the matchmaking queue (G02). */
export interface QueuedMatchInput {
  /** Match id the queue entries were claimed with. */
  id?: Types.ObjectId;
  mode: MatchMode;
  fusionSession: string;
  /** Human Captains in queue order (the first one waited longest). */
  reserved: string[];
  /** Empty slots filled with bots after the bot-fill wait. */
  aiFill: number;
  botRank: RankRef;
  /** Queue match start window (`matchmaking.start_window_s`, Lobby Config #29); default 5 min. */
  startWindowMs?: number;
}

function err(statusCode: number, code: string, message: string) {
  return { statusCode, code, message };
}

/** Match tick at `at` (tick 0 = start), clamped to the match length. */
export function matchTick(match: MatchRow, at: Date): number {
  if (!match.startedAt) return 0;
  const tick = Math.floor((at.getTime() - match.startedAt.getTime()) / TICK_MS);
  const max = match.durationS === null ? Infinity : match.durationS * TICK_HZ;
  return Math.max(0, Math.min(tick, max));
}

/**
 * BF22 (Rank #4): a Captain whose last sign of life (the start, a telemetry
 * ack, a rejoin) is 90 s or more ago has not come back. The window is
 * [last seen, +90 s): at 90 s it is closed.
 */
export function rejoinWindowClosed(
  match: MatchRow,
  p: MatchParticipant,
  now: Date,
): boolean {
  const lastSeen = Math.max(
    p.lastSeenAt.getTime(),
    match.startedAt?.getTime() ?? 0,
  );
  return now.getTime() - lastSeen >= REJOIN_WINDOW_MS;
}

/**
 * BF49 (QA TC-830): a Captain with no sign of life for RIVAL_SILENT_MS has
 * dropped (a force-stop, a lost connection); their 90 s may still be running.
 */
export function rivalSilent(
  match: MatchRow,
  p: MatchParticipant,
  now: Date,
): boolean {
  const lastSeen = Math.max(
    p.lastSeenAt.getTime(),
    match.startedAt?.getTime() ?? 0,
  );
  return now.getTime() - lastSeen >= RIVAL_SILENT_MS;
}

/**
 * BF70: the earlier deadline of a Duel whose last rival is already silent
 * when `me` finishes at the race end; null = keep the deadline. Duel only: a
 * Captain cut from an Elimination sends no telemetry and is not a disconnect.
 */
export function silentRivalDeadline(
  match: MatchRow,
  me: MatchParticipant,
  now: Date,
): Date | null {
  if (
    match.mode !== GameModeCode.DRIFT_DUEL ||
    match.status !== MatchStatus.LIVE ||
    !match.endsAt ||
    !match.deadlineAt ||
    now.getTime() < match.endsAt.getTime() - FINISH_EARLY_SLACK_MS
  ) {
    return null;
  }
  const racing = match.participants.filter(
    (p) => p.ticketId !== me.ticketId && p.exit === null,
  );
  if (!racing.every((p) => rivalSilent(match, p, now))) return null;
  const at = new Date(
    Math.max(now.getTime(), match.endsAt.getTime()) + SILENT_RIVAL_END_GRACE_MS,
  );
  return at < match.deadlineAt ? at : null;
}

/**
 * BF22: the race a rejoining client returns to: its Fusion session, the
 * match clock and the Elimination cuts decided so far (a cut missed while
 * away is applied on return; a Captain cut in those 90 s comes back out).
 */
export function rejoinView(
  match: MatchRow,
): Pick<RejoinResponse, 'fusion_session' | 'started_at' | 'ends_at' | 'cuts'> {
  return {
    fusion_session: match.fusionSession ?? null,
    started_at: match.startedAt ? match.startedAt.getTime() : null,
    ends_at: match.endsAt ? match.endsAt.getTime() : null,
    cuts: (match.cuts ?? [])
      .slice()
      .sort((a, b) => a.window - b.window)
      .map((c) => ({
        window: c.window,
        end_tick: c.end_tick,
        cut: c.cut,
        position: c.position,
        draw: c.draw,
        match_over: c.match_over,
      })),
  };
}

/** Reserved Captains of a queue-formed match without an active ticket. */
export function notArrived(match: MatchRow): string[] {
  const arrived = new Set(
    match.participants
      .filter((p) => p.exit === null)
      .map((p) => String(p.userId)),
  );
  return (match.queue?.reserved ?? []).filter((u) => !arrived.has(u));
}

/** Lowest slot no current participant or roster entry uses. */
export function lowestFreeSlot(used: number[]): number {
  let slot = 0;
  while (used.includes(slot)) slot++;
  return slot;
}

function participantView(p: MatchParticipant): MatchParticipantView {
  return {
    slot: p.slot,
    userId: String(p.userId),
    ticketId: p.ticketId,
    joinTick: p.joinTick,
    exit: p.exit,
    lastSeq: p.lastSeq,
    clientSummary: p.clientSummary,
    rejoins: p.rejoins ?? [],
    ingestFlags: p.ingestFlags ?? [],
  };
}

/**
 * Server-owned match lifecycle (P1 T13, Handoff D1/D2): ticket → start →
 * telemetry → finish; the server decides the roster, start, end and every
 * exit that is not the player's own. States:
 * `open → live → ended → scoring → settled | cancelled`.
 */
@Injectable()
export class MatchService implements OnModuleInit {
  private readonly logger = new Logger(MatchService.name);

  constructor(
    private readonly repo: MatchRepository,
    private readonly tickets: TicketService,
    private readonly matchConfig: MatchConfigService,
    private readonly modeGate: ModeGateService,
    private readonly playSessions: PlaySessionService,
    private readonly roster: MatchRosterService,
    private readonly deadlines: MatchDeadlineScheduler,
    private readonly clock: ClockService,
    private readonly bots: BotService,
  ) {}

  private endedHandler?: MatchEndedHandler;
  private leftHandler?: ParticipantLeftHandler;
  private queueListener?: MatchEndedHandler;
  /** Set by the matchmaking module: Duel/Elimination auto rooms come from the queue only. */
  private queueRequired = false;
  private customRooms?: CustomRoomTicketGate;

  onModuleInit(): void {
    this.deadlines.setHandler((matchId) => this.processDeadline(matchId));
  }

  /** Settlement (T22) registers here; called once a match reaches `ended`. */
  setEndedHandler(handler: MatchEndedHandler): void {
    this.endedHandler = handler;
  }

  /**
   * Settlement registers here (G04): a Captain who leaves a live Drift Club
   * room is settled at once, so the session summary does not wait for the
   * room to empty.
   */
  setParticipantLeftHandler(handler: ParticipantLeftHandler): void {
    this.leftHandler = handler;
  }

  /**
   * Matchmaking (G02) turns this on: an auto Duel / Elimination ticket must
   * name a match the queue formed (Room R1: players never choose opponents).
   * The listener hears when a queue-formed match starts or is cancelled.
   */
  requireQueueForAuto(listener: MatchEndedHandler): void {
    this.queueRequired = true;
    this.queueListener = listener;
  }

  /** Custom Rooms (G05) register here: custom tickets need a started room. */
  setCustomRoomGate(gate: CustomRoomTicketGate): void {
    this.customRooms = gate;
  }

  private async queueChanged(match: MatchRow): Promise<void> {
    if (!match.queue || !this.queueListener) return;
    try {
      await this.queueListener(String(match._id));
    } catch (err) {
      // The queue sweep reconciles it later.
      this.logger.error(
        `match ${String(match._id)} queue update: ${String(err)}`,
      );
    }
  }

  private async ended(matchId: string): Promise<void> {
    if (!this.endedHandler) return;
    try {
      await this.endedHandler(matchId);
    } catch (err) {
      // The recovery sweep settles it later.
      this.logger.error(`match ${matchId} settle trigger: ${String(err)}`);
    }
  }

  private async participantLeft(
    matchId: string,
    ticketId: string,
  ): Promise<void> {
    if (!this.leftHandler) return;
    try {
      await this.leftHandler(matchId, ticketId);
    } catch (err) {
      // Settled with the rest of the room when it ends (recovery sweep).
      this.logger.error(
        `match ${matchId} ticket ${ticketId} early settle: ${String(err)}`,
      );
    }
  }

  // ── Ticket ────────────────────────────────────────────────────────────

  /**
   * `POST /matches/tickets`. Same `request_id` → same ticket; same Fusion
   * session → same match (slots in join order). The mode gate (LC-R4) and the
   * play session are checked only for new tickets.
   */
  async issueTicket(
    userId: string,
    body: TicketRequestDto,
    lang: Language = Language.ENGLISH,
  ): Promise<TicketResponse> {
    const errors = ticketRequestErrors(body);
    if (errors.length > 0) {
      throw new BadRequestException(
        err(400, MATCH_ERRORS.REQUEST_INVALID, errors.join('; ')),
      );
    }

    const replay = await this.repo.findByRequest(userId, body.request_id);
    if (replay) {
      const p = replay.participants.find(
        (x) => String(x.userId) === userId && x.requestId === body.request_id,
      );
      if (p) return this.ticketResponse(p);
    }

    await this.modeGate.assertCanStart(body.mode, body.room_kind, lang);
    // QA Wave 1 (409 on Duels ~50 min after app start): the Captain's own
    // session that went idle no longer refuses the ticket (the client then fell
    // back to the legacy settle: LXP paid, no RC). The ticket counts in the
    // open session or a new one; `claims.play_session_id` carries the id.
    const session = await this.playSessions.forTicket(
      userId,
      body.play_session_id,
    );
    if (!session) {
      throw new ConflictException(
        err(
          409,
          MATCH_ERRORS.PLAY_SESSION_INVALID,
          'Play session is unknown or not yours; open one with POST /play-sessions',
        ),
      );
    }
    if (session.renewed) {
      this.logger.warn(
        `ticket ${body.request_id}: play session ${body.play_session_id} idle or replaced → ${session.id}`,
      );
      body = { ...body, play_session_id: session.id };
    }
    if (body.room_kind === 'custom') {
      await this.customRooms?.assertTicket(userId, body);
    }

    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const match =
        body.room_kind === 'solo'
          ? null
          : await this.repo.findByFusionKey(body.fusion_session!);
      if (!match) {
        if (
          this.queueRequired &&
          body.room_kind === 'auto' &&
          MODE_SIZE[body.mode] !== undefined
        ) {
          throw new ConflictException(
            err(
              409,
              MATCH_ERRORS.QUEUE_REQUIRED,
              'Auto rooms are formed by the matchmaking queue (POST /matchmaking/queue)',
            ),
          );
        }
        const created = await this.createMatch(userId, body);
        if (created) return this.linkCustom(body, created);
        continue; // another player created this Fusion session's match first
      }
      if (await this.rollClubRoom(match)) continue;
      const joined = await this.join(match, userId, body);
      if (joined) return this.linkCustom(body, joined);
    }
    throw new ConflictException(
      err(
        409,
        MATCH_ERRORS.BUSY,
        'Match is busy, retry with the same request_id',
      ),
    );
  }

  private async linkCustom(
    body: TicketRequestDto,
    ticket: TicketResponse,
  ): Promise<TicketResponse> {
    if (body.room_kind !== 'custom' || !this.customRooms) return ticket;
    try {
      await this.customRooms.matchLinked(body, ticket.claims.match_id);
    } catch (err) {
      // The room reads its match from the session later (lobby poll).
      this.logger.error(`custom room ${body.room_code} link: ${String(err)}`);
    }
    return ticket;
  }

  private async createMatch(
    userId: string,
    body: TicketRequestDto,
  ): Promise<TicketResponse | null> {
    const now = this.clock.now();
    const at = now.getTime();
    const mode = body.mode;
    const { pinned, lobby } = await this.matchConfig.pin(mode);
    const durationS = MODE_DURATION_S[mode];
    const openEnded = durationS === null;
    const modeSize = MODE_SIZE[mode] ?? null;
    const capacity =
      mode === GameModeCode.DRIFT_CLUB ? lobby.club.room_size : (modeSize ?? 1);
    const startBy = new Date(at + START_WINDOW_MS);
    const club =
      mode === GameModeCode.DRIFT_CLUB
        ? await this.clubRoomClock(body, lobby, now)
        : null;
    // Drift Club #63: the room's records end when its time runs out.
    const deadlineAt = openEnded
      ? (club?.ends_at ?? new Date(at + OPEN_ENDED_MAX_MS))
      : null;
    const expiresAt = new Date(
      openEnded
        ? deadlineAt!.getTime() + TICKET_AFTER_END_MS
        : startBy.getTime() + durationS * 1000 + TICKET_AFTER_END_MS,
    );
    const botFillWaitS = botFillWaitOf(mode, lobby);
    const botFillAt =
      body.room_kind === 'auto' && modeSize !== null && botFillWaitS !== null
        ? new Date(at + botFillWaitS * 1000)
        : null;
    const id = new Types.ObjectId();
    const base = {
      _id: id,
      mode,
      roomKind: body.room_kind,
      fusionSession: body.fusion_session ?? null,
      roomCode: body.room_code ?? null,
      ranked: body.room_kind === 'auto' && availabilityOf(mode, lobby).ranked,
      progression: body.room_kind !== 'custom',
      capacity,
      modeSize,
      durationS,
      windows:
        mode === GameModeCode.ELIMINATION ? [...ELIMINATION_WINDOWS] : [],
      config: pinned,
      botFillAt,
      startBy,
      expiresAt,
      // Club and Training run from the first ticket (no countdown, no start).
      status: openEnded ? MatchStatus.LIVE : MatchStatus.OPEN,
      startedAt: openEnded ? now : null,
      endsAt: null,
      deadlineAt,
      endedAt: null,
      dayKey: openEnded ? this.clock.dayKey(now) : null,
      cancelReason: null,
      startedBy: null,
      aiFill: 0,
      roster: [],
      club,
    };
    const participant = this.newParticipant(base, 0, userId, body, now);
    const created = await this.repo.insert({
      ...base,
      ...(body.room_kind === 'solo' ? {} : { fusionKey: body.fusion_session }),
      participants: [participant],
    });
    if (!created) return null;
    await this.deadlines.schedule(
      String(id),
      openEnded ? deadlineAt! : startBy,
      openEnded ? 'end' : 'start',
    );
    return this.ticketResponse(participant);
  }

  /**
   * G04: a Drift Club record joins the room clock of the room's live
   * records (rollover), or starts a new one with the timing in Lobby Config.
   * MF9 Room Timer (#59): a new room ends `room_min` after creation (Auto)
   * or after the Host's Start (Custom); a room in its last 5 min takes no
   * new record (#61, #65).
   */
  private async clubRoomClock(
    body: TicketRequestDto,
    lobby: LobbyConfig,
    now: Date,
  ): Promise<ClubRoomInfo> {
    const live = body.fusion_session
      ? await this.repo.findLiveClubRoom(body.fusion_session)
      : null;
    if (live?.club) {
      this.refuseIfClubEnding(live, now);
      return { ...live.club };
    }
    const custom =
      body.room_kind === 'custom'
        ? await this.customRooms?.clubEndsAt(body)
        : null;
    const endsAt = custom ?? clubRoomEndsAt(now, lobby.club.room_min);
    const clock: ClubRoomInfo = {
      epoch: now,
      challenge_s: lobby.club.challenge_s,
      roam_s: lobby.club.roam_s,
      ends_at: endsAt,
    };
    this.refuseIfClubEnding(
      { mode: GameModeCode.DRIFT_CLUB, club: clock },
      now,
    );
    return clock;
  }

  /** Drift Club #61 / #65: no new Captain (or reconnect) in the last 5 min. */
  private refuseIfClubEnding(
    match: Pick<MatchRow, 'mode' | 'club'>,
    now: Date,
  ): void {
    if (
      match.mode === GameModeCode.DRIFT_CLUB &&
      clubClosedToJoin(match.club?.ends_at, now)
    ) {
      throw new ConflictException(
        err(
          409,
          MATCH_ERRORS.CLUB_ROOM_ENDING,
          'This room ends soon; join a new room',
        ),
      );
    }
  }

  /**
   * G04: a Drift Club record whose 8 telemetry slots were all used by past
   * visits, while the room still has space, hands the Fusion session to a new
   * record (same room clock). Players inside keep their tickets.
   */
  private async rollClubRoom(match: MatchRow): Promise<boolean> {
    if (
      match.mode !== GameModeCode.DRIFT_CLUB ||
      match.status !== MatchStatus.LIVE ||
      match.participants.length < match.capacity ||
      match.participants.filter((p) => p.exit === null).length >= match.capacity
    ) {
      return false;
    }
    await this.repo.casUpdate(match._id, match.rev, {
      $unset: { fusionKey: 1 },
    });
    return true; // the caller retries: a fresh record is created
  }

  /**
   * A match formed by the matchmaking queue (G02): open, no tickets yet, the
   * reserved Captains only, bots leased now so the rival-found and versus
   * screens can show them. `ai_fill` is allowed at once (the queue waited).
   */
  async createQueued(input: QueuedMatchInput): Promise<MatchRow> {
    const now = this.clock.now();
    const at = now.getTime();
    const { mode } = input;
    const modeSize = MODE_SIZE[mode];
    const durationS = MODE_DURATION_S[mode];
    if (
      modeSize === undefined ||
      durationS === null ||
      input.reserved.length + input.aiFill !== modeSize
    ) {
      throw new BadRequestException(
        err(400, MATCH_ERRORS.REQUEST_INVALID, `Bad queue group for ${mode}`),
      );
    }
    const { pinned, lobby } = await this.matchConfig.pin(mode);
    const startBy = new Date(
      at + (input.startWindowMs ?? QUEUE_START_WINDOW_MS),
    );
    const expiresAt = new Date(
      startBy.getTime() + durationS * 1000 + TICKET_AFTER_END_MS,
    );
    const id = input.id ?? new Types.ObjectId();
    const slots = Array.from(
      { length: input.aiFill },
      (_, i) => input.reserved.length + i,
    );
    const leased = slots.length
      ? await this.bots.leaseForMatch(id, slots, input.botRank.rank, expiresAt)
      : [];
    const bots: QueuedBot[] = leased.map((b) => ({
      slot: b.slot,
      userId: b.userId,
      seed: b.seed,
      profile: b.profile,
      plate: b.plate,
      playerId: b.playerId,
      displayName: b.displayName,
    }));
    const queue: MatchQueueInfo = {
      formedAt: now,
      reserved: [...input.reserved],
      bots,
      botRank: input.botRank,
    };
    const created = await this.repo.insert({
      _id: id,
      mode,
      roomKind: 'auto',
      fusionSession: input.fusionSession,
      fusionKey: input.fusionSession,
      roomCode: null,
      ranked: availabilityOf(mode, lobby).ranked,
      progression: true,
      capacity: modeSize,
      modeSize,
      durationS,
      windows:
        mode === GameModeCode.ELIMINATION ? [...ELIMINATION_WINDOWS] : [],
      config: pinned,
      botFillAt: now,
      startBy,
      expiresAt,
      status: MatchStatus.OPEN,
      startedAt: null,
      endsAt: null,
      deadlineAt: null,
      endedAt: null,
      dayKey: null,
      cancelReason: null,
      startedBy: null,
      aiFill: 0,
      roster: [],
      participants: [],
      queue,
    });
    if (!created) {
      await this.bots.release(bots.map((b) => b.userId));
      throw new ConflictException(
        err(409, MATCH_ERRORS.BUSY, 'Fusion session already in use'),
      );
    }
    await this.deadlines.schedule(String(id), startBy, 'start');
    return created;
  }

  /**
   * A reserved Captain leaves a queue-formed match before the start (queue
   * Leave, PLY-05c): the match is cancelled with no penalty and the others
   * are re-queued. False when the match is no longer open.
   */
  async leaveQueued(matchId: string, userId: string): Promise<boolean> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const match = await this.repo.findById(matchId);
      if (!match?.queue || match.status !== MatchStatus.OPEN) return false;
      if (!match.queue.reserved.includes(userId)) return false;
      if (await this.cancelQueued(match, this.clock.now(), [userId])) {
        return true;
      }
    }
    return false;
  }

  /**
   * Cancels an open queue-formed match and frees its bots; null on a lost
   * race. `left` = the Captains who left (or never arrived): the queue drops
   * them and re-queues the others.
   */
  private async cancelQueued(
    match: MatchRow,
    now: Date,
    left: string[],
    extra: { $pull?: Record<string, unknown> } = {},
    reason: MatchCancelReason = MatchCancelReason.LEFT_BEFORE_START,
  ): Promise<MatchRow | null> {
    const cancelled = await this.repo.casUpdate(match._id, match.rev, {
      ...extra,
      $set: {
        status: MatchStatus.CANCELLED,
        cancelReason: reason,
        endedAt: now,
        'queue.left': left,
      },
      $unset: { fusionKey: 1 },
    });
    if (!cancelled) return null;
    await this.bots.release((match.queue?.bots ?? []).map((b) => b.userId));
    await this.queueChanged(cancelled);
    return cancelled;
  }

  private async join(
    match: MatchRow,
    userId: string,
    body: TicketRequestDto,
  ): Promise<TicketResponse | null> {
    if (
      match.mode !== body.mode ||
      match.roomKind !== body.room_kind ||
      (match.roomKind === 'custom' && match.roomCode !== body.room_code)
    ) {
      throw new ConflictException(
        err(
          409,
          MATCH_ERRORS.MISMATCH,
          'Fusion session belongs to another mode or room',
        ),
      );
    }
    if (match.queue && !match.queue.reserved.includes(userId)) {
      throw new ConflictException(
        err(
          409,
          MATCH_ERRORS.NOT_RESERVED,
          'This match was formed by the queue for other Captains',
        ),
      );
    }
    const now = this.clock.now();
    if (match.status === MatchStatus.OPEN && now >= match.startBy) {
      await this.processDeadline(String(match._id));
      return null; // closed now; the retry creates a fresh match
    }

    const mine = match.participants.filter((p) => String(p.userId) === userId);
    const active = mine.find((p) => p.exit === null);
    if (active) return this.ticketResponse(active);
    this.refuseIfClubEnding(match, now);

    const lateJoin =
      match.status === MatchStatus.LIVE && match.modeSize === null;
    if (match.status !== MatchStatus.OPEN && !lateJoin) {
      throw new ConflictException(
        err(409, MATCH_ERRORS.STARTED, 'Match already started'),
      );
    }
    if (mine.length > 0 && match.modeSize !== null) {
      throw new ConflictException(
        err(409, MATCH_ERRORS.LEFT, 'You already left this match'),
      );
    }
    if (match.participants.length >= match.capacity) {
      throw new ConflictException(err(409, MATCH_ERRORS.FULL, 'Match is full'));
    }

    const slot = lowestFreeSlot(match.participants.map((p) => p.slot));
    const participant = this.newParticipant(match, slot, userId, body, now);
    if (lateJoin) participant.joinTick = matchTick(match, now);
    const updated = await this.repo.casUpdate(match._id, match.rev, {
      $push: { participants: participant },
    });
    return updated ? this.ticketResponse(participant) : null;
  }

  private newParticipant(
    match: Pick<
      MatchRow,
      | '_id'
      | 'mode'
      | 'roomKind'
      | 'ranked'
      | 'progression'
      | 'botFillAt'
      | 'expiresAt'
      | 'durationS'
      | 'windows'
      | 'config'
    >,
    slot: number,
    userId: string,
    body: TicketRequestDto,
    now: Date,
  ): MatchParticipant {
    const ticketId = ulid(now);
    const claims: TicketClaims = {
      v: 1,
      ticket_id: ticketId,
      match_id: String(match._id),
      user_id: userId,
      slot,
      mode: match.mode,
      room_kind: match.roomKind,
      ranked: match.ranked,
      progression: match.progression,
      play_session_id: body.play_session_id,
      issued_at: now.getTime(),
      expires_at: match.expiresAt.getTime(),
      server_time: now.getTime(),
      bot_fill_at: match.botFillAt ? match.botFillAt.getTime() : null,
      tick_hz: TICK_HZ,
      batch_max_ticks: BATCH_MAX_TICKS,
      observe_hz: match.mode === GameModeCode.TRAINING ? 0 : OBSERVE_HZ,
      duration_s: match.durationS,
      windows: match.windows,
      config: match.config,
    };
    return {
      slot,
      userId: new Types.ObjectId(userId),
      ticketId,
      requestId: body.request_id,
      playSessionId: body.play_session_id,
      carInstanceId: body.car_instance_id ?? null,
      clientBuild: body.client_build,
      ticket: this.tickets.sign(claims),
      claims,
      issuedAt: now,
      joinTick: 0,
      exit: null,
      exitAt: null,
      lastSeq: null,
      clientSummary: null,
      lastSeenAt: now,
      rejoins: [],
      ingestFlags: [],
      validation: null,
    };
  }

  private ticketResponse(p: MatchParticipant): TicketResponse {
    return {
      ticket: p.ticket,
      telemetry_key: this.tickets.telemetryKey(p.ticketId),
      claims: p.claims,
    };
  }

  // ── Start ─────────────────────────────────────────────────────────────

  /**
   * `POST /matches/:id/start` by the master at countdown end; the first call
   * wins and later calls get the same roster. A roster below the mode size
   * cancels the match (A-10: no opponent is never a win).
   */
  async start(claims: TicketClaims, aiFill: number): Promise<StartResponse> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const match = await this.requireMatch(claims.match_id);
      this.requireParticipant(match, claims);
      if (match.status !== MatchStatus.OPEN) return this.startResponse(match);

      const now = this.clock.now();
      if (now >= match.startBy) {
        await this.processDeadline(String(match._id));
        continue;
      }
      if (match.queue && aiFill !== match.queue.bots.length) {
        // The server leased this match's bots when the queue formed it: their
        // count wins over the master's (its AI cars may still be spawning).
        this.logger.warn(
          `match ${String(match._id)} start: ai_fill ${aiFill}, queue leased ${match.queue.bots.length}`,
        );
        aiFill = match.queue.bots.length;
      }
      if (match.queue) {
        // A reserved Captain who never arrived left before the start: no
        // short start, the others are re-queued (GMS R37).
        const missing = notArrived(match);
        if (missing.length > 0) {
          const cancelled = await this.cancelQueued(match, now, missing);
          if (cancelled) return this.startResponse(cancelled);
          continue;
        }
      }
      if (aiFill > 0 && match.roomKind !== 'auto') {
        throw new UnprocessableEntityException(
          err(
            422,
            MATCH_ERRORS.AI_FILL_NOT_ALLOWED,
            'AI fill is for auto rooms only',
          ),
        );
      }
      if (aiFill > 0 && match.botFillAt && now < match.botFillAt) {
        throw new UnprocessableEntityException(
          err(
            422,
            MATCH_ERRORS.AI_FILL_TOO_EARLY,
            'AI fill is not allowed before bot_fill_at',
          ),
        );
      }
      const humans = match.participants
        .filter((p) => p.exit === null)
        .sort((a, b) => a.slot - b.slot);
      if (humans.length + aiFill > match.capacity) {
        throw new UnprocessableEntityException(
          err(422, MATCH_ERRORS.AI_FILL_TOO_MANY, 'More AI than empty slots'),
        );
      }

      const roster: RosterEntry[] = await Promise.all(
        humans.map((p) => this.roster.human(String(p.userId), p.slot)),
      );
      const master = roster.find((r) => r.slot === claims.slot) ?? roster[0];
      const aiSlots: number[] = [];
      for (let i = 0; i < aiFill; i++) {
        aiSlots.push(
          lowestFreeSlot([...roster.map((r) => r.slot), ...aiSlots]),
        );
      }
      // Bots are shown at the human's rank (Rank Algorithm #30, G-18). A
      // queue-formed match already holds its bots (leased at formation).
      const queued = match.queue ?? null;
      const leased = queued
        ? queued.bots
        : aiSlots.length
          ? await this.bots.leaseForMatch(
              match._id,
              aiSlots,
              master.rank.rank,
              match.expiresAt,
            )
          : [];
      for (const bot of leased) {
        roster.push(this.roster.bot(bot, queued?.botRank ?? master.rank));
      }
      roster.sort((a, b) => a.slot - b.slot);
      const bots: MatchBotSlot[] = leased.map((b) => ({
        slot: b.slot,
        userId: b.userId,
        seed: b.seed,
        profile: b.profile,
        ...(b.plate ? { plate: b.plate } : {}),
      }));
      const releaseBots = () =>
        queued
          ? Promise.resolve()
          : this.bots.release(leased.map((b) => b.userId));

      const common = {
        roster,
        aiFill,
        startedBy: new Types.ObjectId(claims.user_id),
        startedAt: now,
        dayKey: this.clock.dayKey(now),
      };
      if (match.modeSize !== null && roster.length < match.modeSize) {
        await releaseBots();
        const cancelled = await this.repo.casUpdate(match._id, match.rev, {
          $set: {
            ...common,
            status: MatchStatus.CANCELLED,
            cancelReason: MatchCancelReason.SHORT_ROSTER,
            endedAt: now,
          },
          $unset: { fusionKey: 1 },
        });
        if (cancelled) return this.startResponse(cancelled);
        continue;
      }

      const endsAt = new Date(now.getTime() + match.durationS! * 1000);
      const deadlineAt = new Date(endsAt.getTime() + DEADLINE_AFTER_END_MS);
      const live = await this.repo.casUpdate(match._id, match.rev, {
        $set: { ...common, bots, status: MatchStatus.LIVE, endsAt, deadlineAt },
      });
      if (!live) {
        await releaseBots();
        continue;
      }
      await this.deadlines.schedule(String(match._id), deadlineAt, 'end');
      await this.queueChanged(live);
      return this.startResponse(live);
    }
    throw new ConflictException(
      err(409, MATCH_ERRORS.BUSY, 'Match is busy, retry'),
    );
  }

  private async startResponse(match: MatchRow): Promise<StartResponse> {
    const roster =
      match.roster.length > 0
        ? match.roster
        : await Promise.all(
            match.participants
              .filter((p) => p.exit === null)
              .map((p) => this.roster.human(String(p.userId), p.slot)),
          );
    return {
      match_id: String(match._id),
      status: match.status === MatchStatus.CANCELLED ? 'cancelled' : 'live',
      started_at: (match.startedAt ?? match.endedAt ?? new Date()).getTime(),
      ends_at: match.endsAt ? match.endsAt.getTime() : null,
      roster,
    };
  }

  // ── Rejoin ────────────────────────────────────────────────────────────

  /**
   * `POST /matches/:id/rejoin`: same ticket and the tick to resume at, within
   * 90 s of the last sign of life (H-#5, Rank #4). BF22: the answer also
   * carries what a relaunched app lost (Fusion session, match clock, the
   * Elimination cuts decided while away). The window is [last seen, +90 s):
   * at 90 s it is closed, as the client's PLY-09 countdown reaches 0:00.
   */
  async rejoin(claims: TicketClaims): Promise<RejoinResponse> {
    const match = await this.requireMatch(claims.match_id);
    const me = this.requireParticipant(match, claims);
    const now = this.clock.now();
    if (match.status === MatchStatus.CANCELLED) {
      throw new GoneException(
        err(410, MATCH_ERRORS.CANCELLED, 'Match was cancelled'),
      );
    }
    if (me.exit !== null) {
      throw new GoneException(
        err(410, MATCH_ERRORS.LEFT, 'You already left this match'),
      );
    }
    const base = {
      ...this.ticketResponse(me),
      ...rejoinView(match),
      server_time: now.getTime(),
    };
    if (match.status === MatchStatus.OPEN) {
      return { ...base, status: match.status, resume_tick: 0 };
    }
    if (
      match.status !== MatchStatus.LIVE ||
      (match.deadlineAt && now >= match.deadlineAt)
    ) {
      throw new GoneException(err(410, MATCH_ERRORS.ENDED, 'Match has ended'));
    }
    // BF49 (QA TC-618, Drift Club #65): a Captain back within 90 s returns to
    // the same room only while more than 5 min are left; else 409
    // CLUB_ROOM_ENDING and the client goes to Drift Club matchmaking.
    this.refuseIfClubEnding(match, now);

    if (rejoinWindowClosed(match, me, now)) {
      await this.repo.setExitIfActive(
        match._id,
        me.ticketId,
        ParticipantExit.DISCONNECTED,
        now,
      );
      throw new GoneException(
        err(
          410,
          MATCH_ERRORS.REJOIN_WINDOW_CLOSED,
          'Rejoin window (90 s) has closed',
        ),
      );
    }
    const tick = matchTick(match, now);
    await this.repo.pushRejoin(match._id, me.ticketId, { at: now, tick });
    return { ...base, status: match.status, resume_tick: tick };
  }

  // ── Finish ────────────────────────────────────────────────────────────

  /** Best effort: a failed touch never fails the finish. */
  private async touchPlaySession(claims: TicketClaims): Promise<void> {
    try {
      await this.playSessions.touch(claims.user_id, claims.play_session_id);
    } catch (e) {
      this.logger.warn(`finish: play session touch failed: ${String(e)}`);
    }
  }

  /**
   * `POST /matches/:id/finish` → 202. Leaving before the end is a quit
   * (RA-R3); leaving an open lobby frees the slot. When every player has
   * left, the match ends and waits for settlement (T22).
   */
  async finish(
    claims: TicketClaims,
    body: FinishMatchDto,
  ): Promise<FinishResponse> {
    // Playing a match is activity (Handoff #3): idle time counts from the
    // finish, not the ticket, so a long Training does not idle the session.
    await this.touchPlaySession(claims);
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const match = await this.requireMatch(claims.match_id);
      const me = this.requireParticipant(match, claims);
      const done = (exit: ParticipantExit): FinishResponse => ({
        match_id: String(match._id),
        status: 'pending',
        exit,
      });
      if (me.exit !== null) return done(me.exit);
      const now = this.clock.now();

      if (match.status === MatchStatus.OPEN && match.queue) {
        // Leaving before the start costs nothing; the match does not start
        // short and the others are re-queued (GMS R18/R37).
        const cancelled = await this.cancelQueued(
          match,
          now,
          [claims.user_id],
          {
            $pull: { participants: { ticketId: me.ticketId } },
          },
        );
        if (cancelled) return done(ParticipantExit.QUIT);
        continue;
      }
      if (match.status === MatchStatus.OPEN) {
        const remaining = match.participants.filter(
          (p) => p.ticketId !== me.ticketId,
        );
        const update =
          remaining.length === 0
            ? {
                $pull: { participants: { ticketId: me.ticketId } },
                $set: {
                  status: MatchStatus.CANCELLED,
                  cancelReason: MatchCancelReason.ABANDONED,
                  endedAt: now,
                },
                $unset: { fusionKey: 1 },
              }
            : { $pull: { participants: { ticketId: me.ticketId } } };
        if (await this.repo.casUpdate(match._id, match.rev, update)) {
          return done(ParticipantExit.QUIT);
        }
        continue;
      }
      if (match.status === MatchStatus.CANCELLED)
        return done(ParticipantExit.QUIT);

      // BF22 (Rank #4, Drift Duel #14): a Duel rival with no sign of life for
      // 90 s did not come back. On an early finish they are disconnected now
      // (the deadline would mark them only after the end), so they no longer
      // count as racing: the Captain finishing after the rival's 90 s ran out
      // wins, not a quit. Only an early `finished` needs it (a finish at the
      // end is never a quit); Duel only: an eliminated Elimination Captain who
      // spectates sends no telemetry either, and is not a disconnect.
      // BF49 (QA TC-830): the same for a rival silent RIVAL_SILENT_MS whose
      // 90 s still run (the early `finished` comes from a client that saw the
      // rival leave): the Captain who stayed is not a quitter. The match ends
      // now, inside the rival's 90 s, so BF33 settles both on the result
      // reached (Rank #4: no disconnect penalty, the match counts).
      const early =
        body.exit === 'finished' &&
        !!match.endsAt &&
        now.getTime() < match.endsAt.getTime() - FINISH_EARLY_SLACK_MS;
      const duelLive =
        early &&
        match.status === MatchStatus.LIVE &&
        match.mode === GameModeCode.DRIFT_DUEL &&
        match.durationS !== null;
      const lapsed = duelLive
        ? match.participants
            .filter(
              (p) =>
                p.ticketId !== me.ticketId &&
                p.exit === null &&
                (rejoinWindowClosed(match, p, now) ||
                  rivalSilent(match, p, now)),
            )
            .map((p) => p.ticketId)
        : [];
      const othersActive = match.participants.some(
        (p) =>
          p.ticketId !== me.ticketId &&
          p.exit === null &&
          !lapsed.includes(p.ticketId),
      );
      let exit =
        body.exit === 'finished'
          ? ParticipantExit.FINISHED
          : ParticipantExit.QUIT;
      // Leaving before the end is a quit while a rival is still racing; when
      // every human rival has already left and no bot races, the match is over
      // for this player (Drift Duel R14: the opponent wins).
      if (
        exit === ParticipantExit.FINISHED &&
        match.endsAt &&
        now.getTime() < match.endsAt.getTime() - FINISH_EARLY_SLACK_MS &&
        (othersActive || (match.bots ?? []).length > 0)
      ) {
        exit = ParticipantExit.QUIT;
      }
      const silentDeadline = othersActive
        ? silentRivalDeadline(match, me, now)
        : null;
      const updated = await this.repo.casUpdate(
        match._id,
        match.rev,
        {
          $set: {
            'participants.$[p].exit': exit,
            'participants.$[p].exitAt': now,
            'participants.$[p].lastSeq': body.last_seq,
            'participants.$[p].clientSummary': body.client_summary,
            ...(lapsed.length > 0
              ? {
                  'participants.$[l].exit': ParticipantExit.DISCONNECTED,
                  'participants.$[l].exitAt': now,
                }
              : {}),
            ...(silentDeadline ? { deadlineAt: silentDeadline } : {}),
            ...(othersActive || match.status !== MatchStatus.LIVE
              ? {}
              : { status: MatchStatus.ENDED, endedAt: now }),
          },
          ...(othersActive ? {} : { $unset: { fusionKey: 1 } }),
        },
        [
          { 'p.ticketId': me.ticketId },
          ...(lapsed.length > 0 ? [{ 'l.ticketId': { $in: lapsed } }] : []),
        ],
      );
      if (updated) {
        if (silentDeadline) {
          await this.deadlines.schedule(
            String(match._id),
            silentDeadline,
            'silent',
          );
        }
        if (updated.status === MatchStatus.ENDED) {
          await this.ended(String(match._id));
        } else if (match.mode === GameModeCode.DRIFT_CLUB) {
          // Not awaited: /finish answers at once; the result route polls.
          void this.participantLeft(String(match._id), me.ticketId);
        }
        return done(exit);
      }
    }
    throw new ConflictException(
      err(409, MATCH_ERRORS.BUSY, 'Match is busy, retry'),
    );
  }

  // ── Deadline ──────────────────────────────────────────────────────────

  /**
   * BullMQ `match-deadline` (also called lazily): cancels an open match not
   * started in time; at end + 60 s marks every player still in the match
   * disconnected (open-ended Club/Training sessions: finished) and ends it.
   */
  async processDeadline(matchId: string): Promise<void> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const match = await this.repo.findById(matchId);
      if (!match) return;
      const now = this.clock.now();

      if (match.status === MatchStatus.OPEN) {
        if (now < match.startBy) return;
        if (match.queue) {
          const cancelled = await this.cancelQueued(
            match,
            now,
            notArrived(match),
            {},
            MatchCancelReason.NOT_STARTED,
          );
          if (cancelled) return;
          continue;
        }
        const done = await this.repo.casUpdate(match._id, match.rev, {
          $set: {
            status: MatchStatus.CANCELLED,
            cancelReason: MatchCancelReason.NOT_STARTED,
            endedAt: now,
          },
          $unset: { fusionKey: 1 },
        });
        if (done) return;
        continue;
      }
      if (
        match.status !== MatchStatus.LIVE ||
        !match.deadlineAt ||
        now < match.deadlineAt
      ) {
        return;
      }
      const exit =
        match.durationS === null
          ? ParticipantExit.FINISHED
          : ParticipantExit.DISCONNECTED;
      const done = await this.repo.casUpdate(
        match._id,
        match.rev,
        {
          $set: {
            'participants.$[p].exit': exit,
            'participants.$[p].exitAt': now,
            status: MatchStatus.ENDED,
            endedAt: match.endsAt ?? now,
          },
          $unset: { fusionKey: 1 },
        },
        [{ 'p.exit': null }],
      );
      if (done) {
        await this.ended(matchId);
        return;
      }
    }
  }

  // ── Result ────────────────────────────────────────────────────────────

  /**
   * `GET /matches/:id/result`. Settlement (T22) fills the breakdown; until
   * then the result is `pending` (or `cancelled`) with zero rewards.
   */
  async result(userId: string, matchId: string): Promise<MatchResultView> {
    const match = await this.repo.findById(matchId);
    const mine = match?.participants.filter((p) => String(p.userId) === userId);
    if (!match || !mine || mine.length === 0) {
      throw new NotFoundException(
        err(404, MATCH_ERRORS.NOT_FOUND, 'Match not found'),
      );
    }
    const me = mine[mine.length - 1];
    const settled = me.settlement;
    if (settled && settled.state !== 'settling') {
      return {
        match_id: String(match._id),
        mode: match.mode,
        status: settled.state,
        notice:
          settled.state === 'voided'
            ? 'validation_issue'
            : settled.state === 'held'
              ? 'under_review'
              : null,
        ...settled.result,
      };
    }
    const status =
      match.status === MatchStatus.CANCELLED ? 'cancelled' : 'pending';
    return {
      match_id: String(match._id),
      mode: match.mode,
      status,
      notice: null,
      outcome: null,
      position: null,
      exit: me.exit ?? ParticipantExit.FINISHED,
      stats: {
        drift_points: 0,
        longest_drift_ms: 0,
        peak_drift_speed_dkmh: 0,
        best_single_drift: 0,
        drift_count: 0,
        drift_ms: 0,
        active_ms: 0,
      },
      exp: { lines: [], base: 0, position_multiplier_pct: 100, final: 0 },
      rc: { base: 0, prosperity_index: 1, granted: 0, cap: null, today: null },
      lxp: { base: 0, multiplier: 1, granted: 0, cap: null, today: null },
      rxp: null,
      standings: match.roster.map((r) => ({
        slot: r.slot,
        player_id: r.player_id,
        display_name: r.display_name,
        drift_points: 0,
        position: null,
      })),
    };
  }

  // ── For telemetry (T14) and anti-cheat (T15) ──────────────────────────

  async requireMatch(matchId: string): Promise<MatchRow> {
    const match = await this.repo.findById(matchId);
    if (!match) {
      throw new NotFoundException(
        err(404, MATCH_ERRORS.NOT_FOUND, 'Match not found'),
      );
    }
    return match;
  }

  /** The participant a ticket belongs to; 403 when it was revoked (left the lobby). */
  requireParticipant(match: MatchRow, claims: TicketClaims): MatchParticipant {
    const p = match.participants.find((x) => x.ticketId === claims.ticket_id);
    if (!p || String(p.userId) !== claims.user_id) {
      throw new ForbiddenException(
        err(
          403,
          MATCH_ERRORS.TICKET_REVOKED,
          'Ticket is no longer part of this match',
        ),
      );
    }
    return p;
  }

  participants(match: MatchRow): MatchParticipantView[] {
    return match.participants.map(participantView);
  }

  telemetryKey(ticketId: string): string {
    return this.tickets.telemetryKey(ticketId);
  }

  touchParticipant(match: MatchRow, ticketId: string, at: Date): Promise<void> {
    return this.repo.touchParticipant(match._id, ticketId, at);
  }

  flagParticipant(
    match: MatchRow,
    ticketId: string,
    reason: string,
    seq: number | null,
  ): Promise<void> {
    return this.repo.pushIngestFlag(match._id, ticketId, {
      reason,
      seq,
      at: this.clock.now(),
    });
  }

  recordValidation(
    match: MatchRow,
    ticketId: string,
    validation: { level: string; reasons: string[]; drift_points: number },
  ): Promise<void> {
    return this.repo.setValidation(match._id, ticketId, {
      ...validation,
      at: this.clock.now(),
    });
  }

  recentValidatedPoints(
    userId: string,
    mode: MatchMode,
    excludeMatch: MatchRow,
    limit: number,
  ): Promise<number[]> {
    return this.repo.recentValidatedPoints(
      userId,
      mode,
      excludeMatch._id,
      limit,
    );
  }

  /** New-player pool count (Room R3): started ranked Auto matches, up to `limit`. */
  countStartedRanked(userId: string, limit: number): Promise<number> {
    return this.repo.countStartedRanked(userId, limit);
  }

  findById(matchId: string): Promise<MatchRow | null> {
    return this.repo.findById(matchId);
  }

  countSharedOnDay(
    userA: string,
    userB: string,
    dayKey: string,
  ): Promise<number> {
    return this.repo.countSharedOnDay(userA, userB, dayKey);
  }
}
