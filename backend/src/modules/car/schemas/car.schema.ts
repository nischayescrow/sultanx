import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum CarStatus {
  NOTACTIVE = 0,
  ACTIVE = 1,
}

@Schema({
  collection: 'cars',
  timestamps: true,
})
export class Car {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ required: true, unique: true })
  assetId: number;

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
