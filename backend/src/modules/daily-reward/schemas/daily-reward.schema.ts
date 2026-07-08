import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  _id: false,
})
export class BumperReward {
  @Prop({
    type: LocalizedText,
    required: true,
  })
  bmpTitleText: LocalizedText;

  @Prop({
    type: LocalizedText,
    required: true,
  })
  bmpAmtText: LocalizedText;

  @Prop({
    type: [SchemaTypes.ObjectId],
    ref: 'GameData',
    required: false,
    default: undefined,
  })
  bumperRewardIds?: Types.ObjectId[];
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
    type: [SchemaTypes.ObjectId],
    ref: 'GameData',
    default: [],
  })
  rewardIds: Types.ObjectId[];

  @Prop({
    type: LocalizedText,
    required: true,
  })
  rewardTitleText: LocalizedText;

  @Prop({
    type: LocalizedText,
    required: true,
  })
  rewardAmtText: LocalizedText;

  @Prop({
    type: BumperReward,
    required: false,
    default: undefined,
  })
  bumperReward?: BumperReward;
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

  @Prop({ type: String, required: true, trim: true, unique: true })
  displayName: string;

  @Prop({ type: [RewardDay], required: true })
  rewards: RewardDay[];

  createdAt: Date;
  updatedAt: Date;
}

export type DailyRewardDocument = HydratedDocument<DailyReward>;
export const DailyRewardSchema = SchemaFactory.createForClass(DailyReward);
