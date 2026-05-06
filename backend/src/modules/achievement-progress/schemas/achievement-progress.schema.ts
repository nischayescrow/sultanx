import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'achievement-progress',
})
export class AchievementProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  user_id: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Achievement', required: true })
  achievement_id: Types.ObjectId;

  @Prop({ type: Number, default: 0 })
  progress: number;

  @Prop({ type: Date, default: null })
  completedAt: Date | null;
}

export type AchmtProgressDoc = HydratedDocument<AchievementProgress>;
export const AchievementProgressSchema =
  SchemaFactory.createForClass(AchievementProgress);
