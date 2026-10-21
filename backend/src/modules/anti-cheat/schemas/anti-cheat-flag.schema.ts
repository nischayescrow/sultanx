import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Same values as DriftGame anti-cheat `AntiCheatFlagStatus` and `Verdict`. */
export enum AntiCheatFlagStatus {
  OPEN = 'open',
  RELEASED = 'released',
  VOIDED = 'voided',
  CLOSED = 'closed',
}

export enum AntiCheatLevel {
  NONE = 'none',
  REVIEW = 'review',
  HOLD = 'hold',
  VOID = 'void',
}

/**
 * DriftGame's `anti_cheat_flags` (Anti_Cheat R11-R14), read-only here: the
 * release and void actions belong to DriftGame (T36) and do not exist yet.
 * Fields and indexes mirror DriftGame anti-cheat/schemas.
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

  @Prop({ type: String, enum: AntiCheatLevel, required: true })
  level: AntiCheatLevel;

  @Prop({ type: [String], default: [] })
  reasons: string[];

  /** `{ rule, verdict, detail }` per rule. Internal: players never see it. */
  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  findings: Record<string, unknown>[];

  @Prop({ type: Number, required: true })
  physicsV: number;

  @Prop({
    type: String,
    enum: AntiCheatFlagStatus,
    default: AntiCheatFlagStatus.OPEN,
  })
  status: AntiCheatFlagStatus;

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
