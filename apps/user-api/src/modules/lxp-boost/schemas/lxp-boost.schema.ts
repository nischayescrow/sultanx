import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { LxpBoostSource } from '../types/lxp-boost.types';

/**
 * One timed LXP multiplier (P5.2.5): Daily Reward Day 2 / Day 6 today, event
 * weekends later. Boosts never stack; the highest active one applies (H-#15).
 */
@Schema({
  collection: 'lxp_boosts',
  timestamps: { createdAt: true, updatedAt: false },
})
export class LxpBoost {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: LxpBoostSource, required: true })
  source: LxpBoostSource;

  /** What granted it, e.g. `daily_reward:{userId}:{dayKey}`; one boost per ref. */
  @Prop({ type: String, required: true })
  sourceRef: string;

  @Prop({ type: Number, required: true, min: 1, max: 10 })
  multiplier: number;

  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  createdAt: Date;
}

export type LxpBoostDocument = HydratedDocument<LxpBoost>;
export const LxpBoostSchema = SchemaFactory.createForClass(LxpBoost);

LxpBoostSchema.index(
  { sourceRef: 1 },
  { unique: true, name: 'sourceRef_1_unique' },
);
/** Active-boost lookup: the user's boosts that have not ended yet. */
LxpBoostSchema.index({ userId: 1, endsAt: -1 }, { name: 'userId_1_endsAt_-1' });
