import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import type { ScoringWindow } from '@/modules/scoring/scoring.types';
import {
  MATCH_MODES,
  MATCH_ROOM_KINDS,
  MatchCancelReason,
  MatchStatus,
  ParticipantExit,
} from '../types/match.types';
import type {
  ClientSummary,
  ClubRoomInfo,
  MatchBotSlot,
  MatchCutRecord,
  MatchMode,
  MatchQueueInfo,
  MatchRoomKind,
  ParticipantSettlement,
  PinnedMatchConfig,
  RosterEntry,
  TicketClaims,
} from '../types/match.types';

@Schema({ _id: false, versionKey: false })
export class MatchRejoin {
  @Prop({ type: Date, required: true })
  at: Date;

  @Prop({ type: Number, required: true })
  tick: number;
}

/** A telemetry problem seen at ingest (T14); anti-cheat turns it into a verdict (T15). */
@Schema({ _id: false, versionKey: false })
export class MatchIngestFlag {
  @Prop({ type: String, required: true })
  reason: string;

  @Prop({ type: Number, default: null })
  seq: number | null;

  @Prop({ type: Date, required: true })
  at: Date;
}

@Schema({ _id: false, versionKey: false })
export class MatchParticipant {
  @Prop({ type: Number, required: true })
  slot: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** ULID; `claims.ticket_id`. */
  @Prop({ type: String, required: true })
  ticketId: string;

  /** Client idempotency key: the same id returns the same ticket. */
  @Prop({ type: String, required: true })
  requestId: string;

  @Prop({ type: String, required: true })
  playSessionId: string;

  @Prop({ type: String, default: null })
  carInstanceId: string | null;

  @Prop({ type: Number, required: true })
  clientBuild: number;

  /** Compact JWS as issued, returned again on retry and rejoin. */
  @Prop({ type: String, required: true })
  ticket: string;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  claims: TicketClaims;

  @Prop({ type: Date, required: true })
  issuedAt: Date;

  /** First tick this participant streams (0, or the join tick in a live Club shard). */
  @Prop({ type: Number, required: true, default: 0 })
  joinTick: number;

  @Prop({ type: String, enum: ParticipantExit, default: null })
  exit: ParticipantExit | null;

  @Prop({ type: Date, default: null })
  exitAt: Date | null;

  @Prop({ type: Number, default: null })
  lastSeq: number | null;

  /** Display values from `finish`; divergence check only. */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  clientSummary: ClientSummary | null;

  /** Last server-observed activity (ticket, start, rejoin, telemetry). */
  @Prop({ type: Date, required: true })
  lastSeenAt: Date;

  @Prop({ type: [SchemaFactory.createForClass(MatchRejoin)], default: [] })
  rejoins: MatchRejoin[];

  @Prop({
    type: [SchemaFactory.createForClass(MatchIngestFlag)],
    default: [],
  })
  ingestFlags: MatchIngestFlag[];

  /** Anti-cheat outcome (T15): `{ level, reasons, drift_points }`. */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  validation: {
    level: string;
    reasons: string[];
    drift_points: number;
    at: Date;
  } | null;

  /** Server settlement (T22): `settling → settled | held | voided`, with the result. */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  settlement?: ParticipantSettlement | null;
}

const MatchParticipantSchema = SchemaFactory.createForClass(MatchParticipant);

/**
 * Server-owned match (Handoff D1). Created by the first ticket for a Fusion
 * session; the server decides who plays, when it starts and ends, and later
 * every score. Times are server time only.
 */
@Schema({ collection: 'matches', timestamps: true, versionKey: false })
export class Match {
  @Prop({ type: String, enum: MATCH_MODES, required: true })
  mode: MatchMode;

  @Prop({ type: String, enum: MATCH_ROOM_KINDS, required: true })
  roomKind: MatchRoomKind;

  @Prop({ type: String, default: null })
  fusionSession: string | null;

  /**
   * Same Fusion session ⇒ same match. Set while the match accepts tickets or
   * is running; removed once it ends so the session id can host a new match.
   */
  @Prop({ type: String })
  fusionKey?: string;

  /** 4-digit Room ID, custom rooms only (H-#28). */
  @Prop({ type: String, default: null })
  roomCode: string | null;

  @Prop({ type: String, enum: MatchStatus, required: true })
  status: MatchStatus;

  /** RXP applies (auto room, Duel or Elimination). */
  @Prop({ type: Boolean, required: true })
  ranked: boolean;

  /** Any EXP/RC/LXP/mission/achievement credit; false in custom rooms. */
  @Prop({ type: Boolean, required: true })
  progression: boolean;

  /** Most slots (humans + AI) the match can hold. */
  @Prop({ type: Number, required: true })
  capacity: number;

  /** Roster needed at start; null = no start (Club, Training). */
  @Prop({ type: Number, default: null })
  modeSize: number | null;

  @Prop({ type: Number, default: null })
  durationS: number | null;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  windows: ScoringWindow[];

  /** Config pinned by the first ticket (`claims.config`). */
  @Prop({ type: SchemaTypes.Mixed, required: true })
  config: PinnedMatchConfig;

  /** Earliest time `ai_fill` is accepted (auto rooms, H-D2). */
  @Prop({ type: Date, default: null })
  botFillAt: Date | null;

  /** An open match not started by then is cancelled. */
  @Prop({ type: Date, required: true })
  startBy: Date;

  /** Ticket expiry (`claims.expires_at`). */
  @Prop({ type: Date, required: true })
  expiresAt: Date;

  @Prop({ type: Date, default: null })
  startedAt: Date | null;

  @Prop({ type: Date, default: null })
  endsAt: Date | null;

  /** Telemetry is accepted until then; missing players become disconnected. */
  @Prop({ type: Date, default: null })
  deadlineAt: Date | null;

  @Prop({ type: Date, default: null })
  endedAt: Date | null;

  /** Asia/Riyadh day of the start (repeat-opponent checks). */
  @Prop({ type: String, default: null })
  dayKey: string | null;

  @Prop({ type: String, enum: MatchCancelReason, default: null })
  cancelReason: MatchCancelReason | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  startedBy: Types.ObjectId | null;

  @Prop({ type: Number, default: 0 })
  aiFill: number;

  /** Locked at start (first call wins). */
  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  roster: RosterEntry[];

  @Prop({ type: [MatchParticipantSchema], default: [] })
  participants: MatchParticipant[];

  /** Bot accounts behind the AI slots (server only; never in a response, H-D2). */
  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  bots?: MatchBotSlot[];

  /** Matchmaking queue formation (G02); null for ticket-created matches. */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  queue?: MatchQueueInfo | null;

  /** Drift Club room clock (G04); null for other modes. */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  club?: ClubRoomInfo | null;

  /** Elimination cuts as decided live (`POST /matches/:id/cuts/:window`). */
  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  cuts?: MatchCutRecord[];

  /** Settlement claim time (`ended → scoring`); a stale claim is retried. */
  @Prop({ type: Date, default: null })
  scoringAt?: Date | null;

  @Prop({ type: Date, default: null })
  settledAt?: Date | null;

  /**
   * Settle claims so far (`ended → scoring`, a stale `scoring` too). The
   * recovery sweep stops at MAX_SETTLE_ATTEMPTS, so a match that fails every
   * time cannot hold its batch forever (M28 R2).
   */
  @Prop({ type: Number, default: 0 })
  settleAttempts?: number;

  /** After a failed attempt the sweep waits until then (growing backoff). */
  @Prop({ type: Date, default: null })
  settleRetryAt?: Date | null;

  /** Optimistic concurrency: every write checks and bumps it. */
  @Prop({ type: Number, required: true, default: 0 })
  rev: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchDocument = HydratedDocument<Match>;

export const MatchSchema = SchemaFactory.createForClass(Match);

MatchSchema.index(
  { fusionKey: 1 },
  {
    unique: true,
    name: 'fusionKey_1_unique',
    partialFilterExpression: { fusionKey: { $type: 'string' } },
  },
);
MatchSchema.index(
  { 'participants.userId': 1, 'participants.requestId': 1 },
  { name: 'participants_userId_requestId' },
);
MatchSchema.index(
  { 'participants.userId': 1, mode: 1, endedAt: -1 },
  { name: 'participants_userId_mode_endedAt' },
);
MatchSchema.index(
  { 'participants.userId': 1, dayKey: 1 },
  { name: 'participants_userId_dayKey' },
);
/** Drift Club room records by Fusion session (G04 Micro Challenges, rollover). */
MatchSchema.index(
  { fusionSession: 1, mode: 1, startedAt: 1 },
  { name: 'fusionSession_1_mode_1_startedAt_1' },
);
/** Settlement recovery sweep: ended or stuck-in-scoring matches. */
MatchSchema.index({ status: 1, endedAt: 1 }, { name: 'status_1_endedAt_1' });
/** Session win streak (MO-02, RA F#7): the player's last settled match in a session. */
MatchSchema.index(
  { 'participants.playSessionId': 1, mode: 1, endedAt: -1 },
  { name: 'participants_playSessionId_mode_endedAt' },
);
