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
  userId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  recentPlayerId: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
    enum: RecentActivityType,
    default: RecentActivityType.NONE,
  })
  recentActivity: number;

  @Prop({
    type: SchemaTypes.Mixed,
    required: false,
  })
  metaData?: Record<string, any>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RecentPlayerDocument = HydratedDocument<RecentPlayer>;

export const RecentPlayerSchema = SchemaFactory.createForClass(RecentPlayer);

RecentPlayerSchema.index({ userId: 1, recentPlayerId: 1, createdAt: -1 });
