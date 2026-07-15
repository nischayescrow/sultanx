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

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchHistoryDocument = HydratedDocument<MatchHistory>;

export const MatchHistorySchema = SchemaFactory.createForClass(MatchHistory);

MatchHistorySchema.index({ roomId: 1, status: 1 });
