import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum CrewRole {
  LEADER = 0,
  OFFICER = 1,
  MEMBER = 2,
}

@Schema({
  collection: 'crew-members',
  timestamps: true,
})
export class CrewMember {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Crew',
    required: true,
    index: true,
  })
  crewId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, enum: CrewRole, required: true })
  role: CrewRole;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewMemberDocument = HydratedDocument<CrewMember>;
export const CrewMemberSchema = SchemaFactory.createForClass(CrewMember);

CrewMemberSchema.index({ userId: 1 }, { unique: true });
CrewMemberSchema.index({ crewId: 1, role: 1 });
CrewMemberSchema.index({ crewId: 1, userId: 1 });
