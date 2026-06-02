import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'achievement',
  timestamps: true,
})
export class Achievement {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: false,
    default: null,
  })
  game_mode: Types.ObjectId;

  @Prop({ type: LocalizedText, required: true })
  requiredTask: LocalizedText;

  @Prop({ type: Number, required: true })
  requiredAmount: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Reward',
    required: true,
  })
  reward_id: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

export type AchievementDocument = HydratedDocument<Achievement>;
export const AchievementSchema = SchemaFactory.createForClass(Achievement);
