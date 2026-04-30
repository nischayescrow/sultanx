import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument } from 'mongoose';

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
    type: Date,
    required: true,
  })
  startDate: Date;

  @Prop({
    type: Date,
    required: true,
  })
  endDate: Date;

  @Prop({ type: String, required: false, trim: true, default: null })
  displayName: string;

  @Prop({ type: [RewardDay], required: true })
  rewards: RewardDay[];

  createdAt: Date;
  updatedAt: Date;
}

export type DailyRewardDocument = HydratedDocument<DailyReward>;
export const DailyRewardSchema = SchemaFactory.createForClass(DailyReward);
