import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { DecalLocation } from '@/modules/car-config/schemas/car-config.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum CarStatus {
  NOTACTIVE = 0,
  ACTIVE = 1,
}

@Schema({ _id: false })
export class DecalGeometry {
  @Prop({ type: Number, enum: DecalLocation, required: true })
  location: DecalLocation;

  @Prop({ type: Number, required: true, min: 0 })
  radius: number;

  @Prop({ type: Number, required: true })
  angle: number;
}

@Schema({
  collection: 'cars',
  timestamps: true,
})
export class Car {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: Number, required: true })
  assetId: number;

  @Prop({
    type: Number,
    enum: CarStatus,
    default: CarStatus.ACTIVE,
  })
  status: number;

  @Prop({ type: [DecalGeometry], required: false, default: [] })
  defaultDecalGeometry: DecalGeometry[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarDocument = HydratedDocument<Car>;
export const CarSchema = SchemaFactory.createForClass(Car);

/** One catalog car row per game-facing assetId. */
CarSchema.index({ assetId: 1 }, { unique: true, name: 'assetId_1_unique' });
