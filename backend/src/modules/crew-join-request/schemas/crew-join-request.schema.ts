import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Player asked to join a public or private crew. */
export enum CrewJoinKind {
  REQUEST = 0,
  /** Crew invited this player. Sending invites is a later slice. */
  INVITE = 1,
}

export enum CrewJoinStatus {
  PENDING = 0,
  ACCEPTED = 1,
  REJECTED = 2,
  CANCELLED = 3,
}

@Schema({
  collection: 'crew-join-requests',
  timestamps: true,
})
export class CrewJoinRequest {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Crew',
    required: true,
    index: true,
  })
  crewId: Types.ObjectId;

  /** Player who would join the crew. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  /** Set when kind is INVITE. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  invitedBy: Types.ObjectId | null;

  @Prop({ type: Number, enum: CrewJoinKind, required: true })
  kind: CrewJoinKind;

  @Prop({
    type: Number,
    enum: CrewJoinStatus,
    default: CrewJoinStatus.PENDING,
  })
  status: CrewJoinStatus;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewJoinRequestDocument = HydratedDocument<CrewJoinRequest>;
export const CrewJoinRequestSchema =
  SchemaFactory.createForClass(CrewJoinRequest);

CrewJoinRequestSchema.index({ crewId: 1, kind: 1, status: 1 });
CrewJoinRequestSchema.index({ userId: 1, kind: 1, status: 1 });
CrewJoinRequestSchema.index(
  { crewId: 1, userId: 1, kind: 1 },
  {
    unique: true,
    partialFilterExpression: { status: CrewJoinStatus.PENDING },
    name: 'crew_join_pending_unique',
  },
);
