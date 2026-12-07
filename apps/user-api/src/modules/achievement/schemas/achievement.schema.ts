import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AchievementTaskKey } from '../types/achievement.type';

@Schema({ _id: false })
export class AchievementTier {
  @Prop({ type: Number, required: true, min: 1 })
  tier: number;

  @Prop({ type: Number, required: true, min: 1 })
  requiredAmount: number;

  /** Per-tier challenge text shown on the achievement screen. */
  @Prop({ type: LocalizedText, required: true })
  requiredTask: LocalizedText;

  /** GameData link for the tier reward (title, avatar, nameFrame, etc.). */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
  })
  rewardId: Types.ObjectId;
}

export const AchievementTierSchema =
  SchemaFactory.createForClass(AchievementTier);

@Schema({
  collection: 'achievement',
  timestamps: true,
})
export class Achievement {
  @Prop({
    type: String,
    enum: AchievementTaskKey,
    required: true,
    unique: true,
    index: true,
  })
  taskKey: AchievementTaskKey;

  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  /** Family-level task label (internal / admin). */
  @Prop({ type: LocalizedText, required: true })
  requiredTask: LocalizedText;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
    index: true,
  })
  gameMode: Types.ObjectId;

  @Prop({ type: [AchievementTierSchema], required: true })
  tiers: AchievementTier[];

  createdAt: Date;
  updatedAt: Date;
}

export type AchievementDocument = HydratedDocument<Achievement>;
export const AchievementSchema = SchemaFactory.createForClass(Achievement);
