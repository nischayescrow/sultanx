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

  /**
   * Last shared match (M10, Friend System R17/R18): a repeat encounter moves
   * the row to the top. Older rows fall back to `createdAt`.
   */
  @Prop({ type: Date, required: false })
  metAt?: Date;

  /** Mode of that match ("Drift Duel · 12 min ago"). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'GameMode', default: null })
  gameModeId?: Types.ObjectId | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RecentPlayerDocument = HydratedDocument<RecentPlayer>;

export const RecentPlayerSchema = SchemaFactory.createForClass(RecentPlayer);

/** One directed edge per pair (create race → E11000). */
RecentPlayerSchema.index(
  { userId: 1, recentPlayerId: 1 },
  { unique: true, name: 'userId_recentPlayerId_unique' },
);

/** Owner list / LRU (newest first). */
RecentPlayerSchema.index(
  { userId: 1, createdAt: -1 },
  { name: 'userId_createdAt' },
);

/** Owner list by last encounter (M10). */
RecentPlayerSchema.index({ userId: 1, metAt: -1 }, { name: 'userId_metAt' });

/** Reverse-side list lookups (`$or` recentPlayerId). */
RecentPlayerSchema.index(
  { recentPlayerId: 1, createdAt: -1 },
  { name: 'recentPlayerId_createdAt' },
);
