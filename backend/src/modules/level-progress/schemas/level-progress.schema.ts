import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Minimal schema for admin hard-delete of level-progress collection. */
@Schema({
  collection: 'level-progress',
  strict: false,
})
export class LevelProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;
}

export type LevelProgressDocument = HydratedDocument<LevelProgress>;
export const LevelProgressSchema = SchemaFactory.createForClass(LevelProgress);
