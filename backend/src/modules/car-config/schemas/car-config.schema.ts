import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({ _id: false })
export class EquippedDecal {
  @Prop({ type: Number, required: true, min: 0 })
  decalAssetId: number;

  @Prop({ type: Number, required: true, min: 0 })
  location: number;

  @Prop({ type: Number, required: true, min: 0 })
  radius: number;

  @Prop({ type: Number, required: true })
  angle: number;
}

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
