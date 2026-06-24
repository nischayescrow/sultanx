import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export enum CarLockedStatus {
  LOCKED = 0,
  UNLOCKED = 1,
}

export enum CarStatus {
  NOTCTIVE = 0,
  ACTIVE = 1,
  DELETED = 2,
}

@Schema({
  collection: 'cars',
  timestamps: true,
})
export class Car {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: Number, required: true })
  topSpeed: number;

  @Prop({ type: Number, required: true })
  breaking: number;

  @Prop({ type: Number, required: true })
  fuel: number;

  @Prop({
    type: Number,
    enum: CarLockedStatus,
    default: CarLockedStatus.LOCKED,
  })
  locked: number;

  @Prop({ type: Number, required: true })
  unlockedAtLevel: number;

  @Prop({
    type: Number,
    enum: CarStatus,
    default: CarStatus.ACTIVE,
  })
  status: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarDocument = HydratedDocument<Car>;
export const CarSchema = SchemaFactory.createForClass(Car);
