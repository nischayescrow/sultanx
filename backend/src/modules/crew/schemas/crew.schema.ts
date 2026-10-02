import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum CrewVisibility {
  PUBLIC = 0,
  PRIVATE = 1,
}

/** Safety ceilings. Live limits come from the active crew config. */
export const CREW_NAME_SAFETY_MAX = 64;
export const CREW_TAG_SAFETY_MAX = 8;

@Schema({
  collection: 'crews',
  timestamps: true,
})
export class Crew {
  @Prop({
    type: String,
    required: true,
    trim: true,
    maxlength: CREW_NAME_SAFETY_MAX,
  })
  name: string;

  /** Lowercase name used for uniqueness. */
  @Prop({ type: String, required: true })
  nameLower: string;

  @Prop({
    type: String,
    required: true,
    uppercase: true,
    trim: true,
    maxlength: CREW_TAG_SAFETY_MAX,
  })
  tag: string;

  @Prop({ type: Number, required: true, min: 1 })
  emblemId: number;

  @Prop({
    type: Number,
    enum: CrewVisibility,
    required: true,
    index: true,
  })
  visibility: CrewVisibility;

  @Prop({ type: String, required: true })
  crewCode: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  leaderId: Types.ObjectId;

  @Prop({ type: Number, required: true, default: 1, min: 1 })
  memberCount: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewDocument = HydratedDocument<Crew>;
export const CrewSchema = SchemaFactory.createForClass(Crew);

CrewSchema.index({ nameLower: 1 }, { unique: true });
CrewSchema.index({ tag: 1 }, { unique: true });
CrewSchema.index({ crewCode: 1 }, { unique: true });
CrewSchema.index({ visibility: 1, memberCount: -1 });
