import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

@Schema({
  collection: 'daily-reward',
  timestamps: true,
})
export class DailyReward {
  @Prop({
    type: Number,
    required: true,
    min: 1,
    max: 7,
    unique: true,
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

  createdAt?: Date;
  updatedAt?: Date;
}

export type DailyRewardDocument = HydratedDocument<DailyReward>;
export const DailyRewardSchema = SchemaFactory.createForClass(DailyReward);
