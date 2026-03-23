import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum MatchStatus {
  NOT_STARTED = 0,
  COMPLETED = 1,
  ABORTED = 2,
}

export enum DoNotFinishReason {
  NONE = 0,
  DISCONNECTED = 1,
  ABORTED = 2,
}

@Schema({
  _id: false,
})
export class Player {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  id: Types.ObjectId;

  @Prop({
    type: Boolean,
    required: true,
    default: false,
  })
  is_master: boolean;

  @Prop({
    type: SchemaTypes.ObjectId,
    // ref: 'User',
    required: true,
  })
  car_id: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  position: number;

  @Prop({
    type: Boolean,
    required: true,
    default: false,
  })
  finished: boolean;

  @Prop({
    type: Number,
    required: true,
  })
  finish_time_ms: number;

  @Prop({
    type: Number,
    required: true,
    enum: DoNotFinishReason,
    default: DoNotFinishReason.NONE,
  })
  dnf_reason: number;
}

@Schema({ _id: false })
export class Rewards {
  @Prop({ type: Number, required: true, default: 0 })
  xp: number;

  @Prop({ type: Number, required: true, default: 0 })
  coins: number;
}

@Schema({ _id: false })
export class PlayerState {
  @Prop({ type: Number, required: true, default: 0 })
  drift_score: Number;

  @Prop({ type: Number, required: true, default: 0 })
  top_speed: Number;

  @Prop({ type: Number, required: true, default: 0 })
  nitro_usage: Number;

  @Prop({ type: Number, required: true, default: 0 })
  crashes: Number;
}

@Schema({
  collection: 'match-history',
  timestamps: true,
})
export class MatchHistory extends Document {
  @Prop({
    type: String,
    required: true,
    unique: true,
  })
  room_id: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
  })
  game_mode: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    // ref: 'GameMode',
    required: true,
  })
  map_id: Types.ObjectId;

  @Prop({ type: [Player], required: true, default: [] })
  players: Player[];

  @Prop({ type: Rewards, required: true })
  rewards: Rewards;

  @Prop({ type: PlayerState, required: true })
  state: PlayerState;

  @Prop({ type: Number, enum: MatchStatus, default: MatchStatus.NOT_STARTED })
  status: number;

  @Prop({ type: Date })
  started_at: Date;

  @Prop({ type: Date })
  ended_at: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchHistoryDocument = HydratedDocument<MatchHistory>;

export const MatchHistorySchema = SchemaFactory.createForClass(MatchHistory);
