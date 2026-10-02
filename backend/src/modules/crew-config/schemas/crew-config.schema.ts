import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum CrewConfigStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Schema({
  collection: 'crew-configs',
  timestamps: true,
})
export class CrewConfig {
  @Prop({
    type: String,
    enum: CrewConfigStatus,
    required: true,
    default: CrewConfigStatus.ACTIVE,
    index: true,
  })
  status: CrewConfigStatus;

  /** Maximum players in one crew, including the Leader. */
  @Prop({ type: Number, required: true, min: 1 })
  maxMembers: number;

  /** Officers besides the Leader. */
  @Prop({ type: Number, required: true, min: 0 })
  maxOfficers: number;

  @Prop({ type: Number, required: true, min: 1 })
  nameMinLength: number;

  @Prop({ type: Number, required: true, min: 1 })
  nameMaxLength: number;

  @Prop({ type: Number, required: true, min: 1 })
  tagMinLength: number;

  @Prop({ type: Number, required: true, min: 1 })
  tagMaxLength: number;

  @Prop({ type: [Number], required: true })
  emblemIds: number[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewConfigDocument = HydratedDocument<CrewConfig>;
export const CrewConfigSchema = SchemaFactory.createForClass(CrewConfig);
