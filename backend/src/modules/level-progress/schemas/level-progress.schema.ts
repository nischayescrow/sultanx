import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'level-progress',
})
export class LevelProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  user_id: Types.ObjectId;

  @Prop({ type: Number, default: 0, max: 50 })
  prev_level: number;

  @Prop({ type: Number, default: 0, max: 50 })
  current_level: number;

  @Prop({ type: Date, required: true })
  changed_at: Date;
}

export type LevelProgressDocument = HydratedDocument<LevelProgress>;
export const LevelProgressSchema = SchemaFactory.createForClass(LevelProgress);
