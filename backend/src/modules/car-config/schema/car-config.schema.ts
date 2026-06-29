import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'car-configs',
  timestamps: true,
})
export class CarConfig {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    default: null,
  })
  baseCarId: Types.ObjectId;

  @Prop({
    type: Date,
    default: new Date(),
  })
  acquiredAt: Date;

  @Prop({
    type: [SchemaTypes.ObjectId],
    default: null,
  })
  decal: Types.ObjectId[];

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  rims: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarConfigDocument = HydratedDocument<CarConfig>;

export const CarConfigSchema = SchemaFactory.createForClass(CarConfig);
