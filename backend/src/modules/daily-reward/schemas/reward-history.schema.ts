import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { RewardTypes } from './daily-reward.schema';

@Schema({
  collection: 'reward-history',
  timestamps: true,
})
export class RewardHistory {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    require: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'DailyReward',
    require: true,
  })
  cycle_id: Types.ObjectId;

  @Prop({
    type: Date,
    required: true,
  })
  date: Date;

  @Prop({
    type: Number,
    enum: RewardTypes,
    required: true,
  })
  reward_type: number;

  @Prop({
    type: String,
    default: null,
  })
  item_id: string;

  @Prop({
    type: Number,
    required: true,
    min: 1,
  })
  amount: number;

  @Prop({
    type: Date,
    required: true,
  })
  claimedAt: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RewardHistoryDocument = HydratedDocument<RewardHistory>;
export const RewardHistorySchema = SchemaFactory.createForClass(RewardHistory);
