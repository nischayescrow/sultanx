import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum RecentActivityType {
  NONE = 0,
  MATCH = 1,
  CHAT = 2,
}

@Schema({
  collection: 'recent-players',
  timestamps: true,
})
export class RecentPlayer {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  recent_player_id: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
    enum: RecentActivityType,
    default: RecentActivityType.NONE,
  })
  recent_activity: number;

  @Prop({
    type: SchemaTypes.Mixed,
    required: false,
  })
  meta_data?: Record<string, any>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RecentPlayerDocument = HydratedDocument<RecentPlayer>;

export const RecentPlayerSchema = SchemaFactory.createForClass(RecentPlayer);
