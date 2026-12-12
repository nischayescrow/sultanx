import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  QUEUE_MODES,
  QUEUE_POOLS,
  QUEUE_STATES,
  type QueueMode,
  type QueuePool,
  type QueueState,
} from '../types/matchmaking.types';

/**
 * One Captain in the Auto Room queue (Room System R1, R3, R27–R32). One row
 * per player: queuing again restarts the search. The queue never times out
 * (LC-R1); a row is dropped only when the player leaves, stops polling (a
 * disconnect: no queue hold, R31) or the mode is switched off (LC-R4).
 */
@Schema({ collection: 'matchmaking_queue', timestamps: true })
export class MatchmakingEntry {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: QUEUE_MODES, required: true })
  mode: QueueMode;

  @Prop({ type: String, enum: QUEUE_STATES, required: true })
  state: QueueState;

  /** Ladder points when queued (rank entry RXP + sub-tier progress). */
  @Prop({ type: Number, required: true })
  mmr: number;

  /** `new` = still in the first N ranked matches (Room R3). */
  @Prop({ type: String, enum: QUEUE_POOLS, required: true })
  pool: QueuePool;

  /**
   * Started ranked Auto matches so far (capped at the pool size).
   * Server-only: never sent to the client (Room System Rules #3).
   */
  @Prop({ type: Number, required: true, default: 0 })
  poolMatches: number;

  /** Search start; kept when a Captain is re-queued after a pre-start leave. */
  @Prop({ type: Date, required: true })
  queuedAt: Date;

  /** Last poll; a silent client is treated as disconnected. */
  @Prop({ type: Date, required: true })
  lastSeenAt: Date;

  /** Garage-selected car (display only on the rival / versus screens). */
  @Prop({ type: String, default: null })
  car: string | null;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  matchId: Types.ObjectId | null;

  @Prop({ type: String, default: null })
  fusionSession: string | null;

  /** True after a matched Captain left before the start and this one was re-queued. */
  @Prop({ type: Boolean, default: false })
  requeued: boolean;

  /** `MODE_UNAVAILABLE` / `MAINTENANCE` when state = removed (PLY-03). */
  @Prop({ type: String, default: null })
  removedCode: string | null;

  /**
   * BF26 EX-005: this search is out of the queue tests (test account or
   * cheat-flagged at the search start): live band, no exposure.
   */
  @Prop({ type: Boolean, default: false })
  abExcluded: boolean;

  /**
   * BF26 EX-005 (Maulik §90 "EG + MA"): the Captain's saved store country at
   * the search start, read only while a queue test is live; the geo fence of
   * the queue test is checked against it. Null = unknown (outside any fence).
   */
  @Prop({ type: String, default: null })
  abCountry: string | null;

  /** TTL clean-up of abandoned rows. */
  @Prop({ type: Date, required: true })
  expireAt: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchmakingEntryDocument = HydratedDocument<MatchmakingEntry>;
export const MatchmakingEntrySchema =
  SchemaFactory.createForClass(MatchmakingEntry);

MatchmakingEntrySchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
/** The matcher: searching rows of a mode, longest wait first. */
MatchmakingEntrySchema.index(
  { mode: 1, state: 1, queuedAt: 1 },
  { name: 'mode_1_state_1_queuedAt_1' },
);
MatchmakingEntrySchema.index(
  { matchId: 1 },
  {
    name: 'matchId_1',
    partialFilterExpression: { matchId: { $type: 'objectId' } },
  },
);
MatchmakingEntrySchema.index(
  { expireAt: 1 },
  { name: 'expireAt_ttl', expireAfterSeconds: 0 },
);
