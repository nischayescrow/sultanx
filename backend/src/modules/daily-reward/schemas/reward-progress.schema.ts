import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({ _id: false })
export class UserClaimState {
  @Prop({
    type: Boolean,
    default: false,
  })
  day1: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  day2: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  day3: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  day4: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  day5: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  day6: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  day7: boolean;

  @Prop({
    type: Boolean,
    default: false,
  })
  bumper_reward_claimed: boolean;
}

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
    type: UserClaimState,
    default: {
      day1: false,
      day2: false,
      day3: false,
      day4: false,
      day5: false,
      day6: false,
      day7: false,
      bumper_reward_claimed: false,
    },
  })
  claimState: UserClaimState;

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
