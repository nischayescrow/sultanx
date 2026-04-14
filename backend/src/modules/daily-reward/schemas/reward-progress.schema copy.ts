import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'reward-progress',
  timestamps: true,
})
export class RewardProgress {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    require: true,
    unique: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'DailyReward',
    require: true,
  })
  cycle_id: Types.ObjectId;

  @Prop({
    type: Number,
    default: 1,
    min: 1,
    max: 7,
  })
  currentDay: number;

  @Prop({
    type: Date,
    default: null,
  })
  lastClaimedAt: Date;

  @Prop({
    type: Number,
    default: 0,
  })
  streak: number;

  @Prop({
    type: Boolean,
    default: false,
  })
  claimedToday: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RewardProgressDocument = HydratedDocument<RewardProgress>;
export const RewardProgressSchema =
  SchemaFactory.createForClass(RewardProgress);
