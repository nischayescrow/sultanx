import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Minimal schema for admin hard-delete of rank-progress collection. */
@Schema({
  collection: 'rank-progress',
  strict: false,
})
export class RankProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;
}

export type RankProgressDocument = HydratedDocument<RankProgress>;
export const RankProgressSchema = SchemaFactory.createForClass(RankProgress);
