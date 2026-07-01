import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'daily-reward-progress',
  timestamps: true,
})
export class RewardProgress {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    require: true,
    unique: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: Number,
    default: 0,
  })
  claimStateMask: number;

  @Prop({
    type: Boolean,
    default: false,
  })
  bumperRewardClaimed: boolean;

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

  createdAt?: Date;
  updatedAt?: Date;
}

export type RewardProgressDocument = HydratedDocument<RewardProgress>;
export const RewardProgressSchema =
  SchemaFactory.createForClass(RewardProgress);

RewardProgressSchema.index({ userId: 1, cycleId: 1 }, { unique: true });
