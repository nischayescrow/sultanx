import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Verdict } from '../rules/types';
import type { Finding } from '../rules/types';

/** Review queue state (admin release / void arrives with T36). */
export enum AntiCheatFlagStatus {
  OPEN = 'open',
  RELEASED = 'released',
  VOIDED = 'voided',
  /** A later validation of the same match found nothing. */
  CLOSED = 'closed',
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
