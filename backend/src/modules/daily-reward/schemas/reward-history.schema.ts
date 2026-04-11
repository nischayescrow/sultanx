import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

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
    type: Number,
    default: 1,
    min: 1,
    max: 7,
  })
  day: number;

  @Prop({
    type: String,
    required: true,
  })
  reward_type: string;

  @Prop({
    type: Number,
    required: true,
    min: 1,
  })
  amount: number;

  @Prop({
    type: Boolean,
    default: false,
  })
  isSpecial: boolean;

  @Prop({
    type: Date,
    default: null,
  })
  claimedAt: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RewardHistoryDocument = HydratedDocument<RewardHistory>;
export const RewardHistorySchema = SchemaFactory.createForClass(RewardHistory);
