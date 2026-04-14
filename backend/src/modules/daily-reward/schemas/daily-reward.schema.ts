import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument, Types } from 'mongoose';

export enum RewardTypes {
  'COINS' = 0,
  'XP' = 1,
  'CAR' = 2,
}

@Schema({
  _id: false,
})
export class RewardDay {
  @Prop({
    type: Number,
    required: true,
    min: 1,
    max: 7,
  })
  day: number;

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
    type: Boolean,
    default: false,
  })
  isSpecial: boolean;
}

@Schema({
  collection: 'daily-reward',
  timestamps: true,
})
export class DailyReward extends Document {
  @Prop({
    type: Boolean,
    default: false,
  })
  isActive: boolean;

  @Prop({
    type: String,
    required: true,
    unique: true,
  })
  version: string;

  @Prop({ type: [RewardDay], required: true })
  rewards: RewardDay[];

  createdAt: Date;
  updatedAt: Date;
}

export type DailyRewardDocument = HydratedDocument<DailyReward>;
export const DailyRewardSchema = SchemaFactory.createForClass(DailyReward);
