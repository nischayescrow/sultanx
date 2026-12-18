import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Verdict } from '../rules/types';
import type { Finding } from '../rules/types';

/** Review queue state (ADM-19b decisions: BF34a #12). */
export enum AntiCheatFlagStatus {
  OPEN = 'open',
  /** No action: review only, the result stands. */
  RELEASED = 'released',
  /** The match is not counted (Void, or Reclaim). */
  VOIDED = 'voided',
  /** BF34a: voided and the account suspended (Suspension Screen + Ban Appeal). */
  SUSPENDED = 'suspended',
  /** A later validation of the same match found nothing. */
  CLOSED = 'closed',
}

/** ADM-19b enforcement option a reviewer applied (BF34a #12). */
export enum AntiCheatOutcome {
  RELEASE = 'release',
  VOID = 'void',
  SUSPEND = 'suspend',
  RECLAIM = 'reclaim',
}

/** A place on the season ladder before / after a take-back (BF69). */
export interface AntiCheatLadderPlace {
  rank: number;
  subTier: number;
  rankXp: number;
}

/**
 * What a voided match had paid and what was taken back (Anti-Cheat #12, #14).
 * RC and LXP go back through RECLAIM ledger rows. Rows decided before BF69
 * have the RC fields only.
 */
export interface AntiCheatReclaim {
  /** RC the match paid. */
  rcOwed: number;
  /** RC debited so far (never more than the balance; RC never goes below 0). */
  rcTaken: number;
  at: Date;
  lxpOwed?: number;
  lxpTaken?: number;
  /** RXP the match really added to the season ladder. */
  rxpOwed?: number;
  rxpTaken?: number;
  /** RXP given back, when the voided match had cost RXP. */
  rxpReturned?: number;
  /** Match EXP, and how much of it was taken off the Crew EXP. */
  expOwed?: number;
  expTaken?: number;
  levelBefore?: number | null;
  levelAfter?: number | null;
  /** The season the RXP belongs to (the season the match started in). */
  seasonId?: number | null;
  rankBefore?: AntiCheatLadderPlace | null;
  rankAfter?: AntiCheatLadderPlace | null;
  /** Parts that failed; Reclaim finishes them. Empty when all is done. */
  pending?: string[];
}

/**
 * The other Captain of a Drift Duel, corrected to a win against 0 because this
 * flag voided the match after it was paid (BF73, Rank Algorithm #29).
 */
export interface AntiCheatCorrection {
  userId: Types.ObjectId;
  /** Their result before; null while it is not corrected yet. */
  outcomeBefore: 'win' | 'loss' | 'draw' | null;
  rcAdded: number;
  lxpAdded: number;
  /** Match EXP. */
  expAdded: number;
  /** RXP added to the season ladder. */
  rxpAdded: number;
  levelBefore?: number | null;
  levelAfter?: number | null;
  seasonId?: number | null;
  rankBefore?: AntiCheatLadderPlace | null;
  rankAfter?: AntiCheatLadderPlace | null;
  /** NT-041 is in their Inbox (never for a match they had already won). */
  messageSent: boolean;
  at: Date;
  /** Parts that failed; Reclaim finishes them. Empty when all is done. */
  pending: string[];
}

/**
 * One flagged participant of a validated match (P1 T15, AC-R11–R14).
 * Internal only: players see a generic notice, never the reasons (AC-R12).
 */
@Schema({ collection: 'anti_cheat_flags', timestamps: true, versionKey: false })
export class AntiCheatFlag {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Match', required: true })
  matchId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, required: true })
  slot: number;

  @Prop({ type: String, required: true })
  mode: string;

  @Prop({ type: String, enum: Verdict, required: true })
  level: Verdict;

  /** Rule ids, e.g. `max_speed`, `observation_divergence`. */
  @Prop({ type: [String], default: [] })
  reasons: string[];

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  findings: Finding[];

  @Prop({ type: Number, required: true })
  physicsV: number;

  @Prop({
    type: String,
    enum: AntiCheatFlagStatus,
    default: AntiCheatFlagStatus.OPEN,
  })
  status: AntiCheatFlagStatus;

  /**
   * M26d: why the case was closed without a review. `test_account`: the
   * Captain is a QA test account (Customer Support #21: anti-cheat cases are
   * auto-closed). Null for every other row.
   */
  @Prop({ type: String, default: null })
  autoClosedReason: string | null;

  /** BF34a #12: the reviewer's decision (null while open). */
  @Prop({ type: String, enum: AntiCheatOutcome, default: null })
  outcome: AntiCheatOutcome | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  decidedBy: Types.ObjectId | null;

  /** Counts per period (ADM-19a "Voided / Suspended [PERIOD]") read this. */
  @Prop({ type: Date, default: null })
  decidedAt: Date | null;

  @Prop({ type: String, default: null, maxlength: 1000 })
  decisionReason: string | null;

  /** The suspension a Suspend decision made (flag ↔ appeal link). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Suspension', default: null })
  suspensionId: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  reclaim: AntiCheatReclaim | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  correction?: AntiCheatCorrection | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type AntiCheatFlagDocument = HydratedDocument<AntiCheatFlag>;

export const AntiCheatFlagSchema = SchemaFactory.createForClass(AntiCheatFlag);

AntiCheatFlagSchema.index(
  { matchId: 1, slot: 1 },
  { unique: true, name: 'matchId_1_slot_1_unique' },
);
AntiCheatFlagSchema.index(
  { status: 1, level: 1, createdAt: -1 },
  { name: 'status_1_level_1_createdAt_-1' },
);
AntiCheatFlagSchema.index(
  { userId: 1, createdAt: -1 },
  { name: 'userId_1_createdAt_-1' },
);
/** BF34a: ADM-19a Voided / Suspended per period. */
AntiCheatFlagSchema.index(
  { status: 1, decidedAt: -1 },
  { name: 'status_1_decidedAt_-1' },
);
