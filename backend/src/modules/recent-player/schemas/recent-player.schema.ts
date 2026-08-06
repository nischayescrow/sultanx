import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Minimal schema for admin hard-delete of recent-players collection. */
@Schema({
  collection: 'recent-players',
  timestamps: true,
  strict: false,
})
export class RecentPlayer {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  recentPlayerId: Types.ObjectId;
}

export type RecentPlayerDocument = HydratedDocument<RecentPlayer>;
export const RecentPlayerSchema = SchemaFactory.createForClass(RecentPlayer);
