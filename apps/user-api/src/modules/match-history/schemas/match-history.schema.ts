import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum MatchStatus {
  CREATED = 0,
  COMPLETED = 1,
}

export enum DoNotFinishReason {
  NONE = 0,
  DISCONNECTED = 1,
  ABORTED = 2,
}

/** Lobby snapshot row from Unity settle `players[]` (overwritten per settle). */
@Schema({ _id: false })
export class MatchLobbyScoreboardPlayer {
  @Prop({ type: String, required: true })
  player_name: string;

  /** Real player numeric id as string, or `"AI"` for bots. */
  @Prop({ type: String, required: true })
  playerId: string;

  @Prop({ type: Number, required: true, default: 0 })
  drift_score: number;

  @Prop({ type: Number, required: true, default: 0 })
  peak_drift_speed: number;

  @Prop({ type: Number, required: true, default: 0 })
  longest_drift_time: number;

  @Prop({ type: Number, required: true, default: 0 })
  equipped_avatar: number;

  @Prop({ type: Number, required: true, default: 0 })
  equipped_avatarFrame: number;

  /**
   * Set when the Captain deleted their account (Legal Rule 3): name and id
   * are stripped and clients show their keyed "Deleted Captain" string.
   */
  @Prop({ type: Boolean })
  deleted?: boolean;
}

export const MatchLobbyScoreboardPlayerSchema = SchemaFactory.createForClass(
  MatchLobbyScoreboardPlayer,
);

@Schema({
  collection: 'match-history',
  timestamps: true,
})
export class MatchHistory extends Document {
  @Prop({
    type: String,
    required: true,
  })
  roomId: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
  })
  gameMode: Types.ObjectId;

  @Prop({ type: Number, enum: MatchStatus, default: MatchStatus.CREATED })
  status: MatchStatus;

  @Prop({ type: Date })
  startedAt: Date;

  @Prop({ type: Date, default: null, nullable: true })
  endedAt: Date;

  /** Latest lobby scoreboard snapshot (last settle overwrite wins). */
  @Prop({ type: [MatchLobbyScoreboardPlayerSchema], default: [] })
  scoreboard: MatchLobbyScoreboardPlayer[];

  @Prop({ type: Number, default: 0 })
  scoreboardVersion: number;

  @Prop({ type: Date, default: null })
  scoreboardUpdatedAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchHistoryDocument = HydratedDocument<MatchHistory>;

export const MatchHistorySchema = SchemaFactory.createForClass(MatchHistory);

/** At most one active (CREATED) match per Unity room; COMPLETED rows drop out of the index. */
MatchHistorySchema.index(
  { roomId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: MatchStatus.CREATED },
    name: 'match_history_created_roomId_unique',
  },
);
