import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  PlaySessionCloseReason,
  PlaySessionOpenReason,
} from '../types/play-session.types';

/**
 * Server-owned play session (Handoff #3): the scope of the win streak
 * (DD-R13, EL-R14). One open session per player; it ends on a cold start
 * or after 30 minutes without activity. Times are server time only.
 */
@Schema({ collection: 'play_sessions', timestamps: false, versionKey: false })
export class PlaySession {
  /** ULID, sent by the client as `play_session_id`. */
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Boolean, required: true })
  open: boolean;

  @Prop({ type: String, enum: PlaySessionOpenReason, required: true })
  openReason: PlaySessionOpenReason;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  /** Last server-observed activity (session call or match ticket). */
  @Prop({ type: Date, required: true })
  lastSeenAt: Date;

  @Prop({ type: Date, default: null })
  closedAt: Date | null;

  @Prop({ type: String, enum: PlaySessionCloseReason, default: null })
  closeReason: PlaySessionCloseReason | null;
}

export type PlaySessionDocument = HydratedDocument<PlaySession>;

export const PlaySessionSchema = SchemaFactory.createForClass(PlaySession);

/** At most one open session per player, even if two cold starts race. */
PlaySessionSchema.index(
  { userId: 1 },
  {
    unique: true,
    name: 'userId_1_open_unique',
    partialFilterExpression: { open: true },
  },
);
PlaySessionSchema.index({ userId: 1, startedAt: -1 });
/** Closed sessions are kept 90 days (streaks only look at the current one). */
PlaySessionSchema.index(
  { lastSeenAt: 1 },
  {
    name: 'lastSeenAt_1_closed_ttl',
    expireAfterSeconds: 60 * 60 * 24 * 90,
    partialFilterExpression: { open: false },
  },
);
