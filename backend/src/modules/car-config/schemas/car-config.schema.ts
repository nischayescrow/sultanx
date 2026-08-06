import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Minimal schema for admin hard-delete of car-configs collection. */
@Schema({
  collection: 'car-configs',
  timestamps: true,
  strict: false,
})
export class CarConfig {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;
}

export type CarConfigDocument = HydratedDocument<CarConfig>;
export const CarConfigSchema = SchemaFactory.createForClass(CarConfig);
