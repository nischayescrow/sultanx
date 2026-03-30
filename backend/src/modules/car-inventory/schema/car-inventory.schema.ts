import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'car-inventory',
  timestamps: true,
})
export class CarInventoy {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    default: null,
  })
  base_car_id: Types.ObjectId;

  @Prop({
    type: Date,
    default: new Date(),
  })
  acquiredAt: Date;

  @Prop({
    type: Boolean,
    default: false,
  })
  is_equipped: boolean;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  tyer_type: Types.ObjectId;

  @Prop({
    type: String,
    default: null,
  })
  paint: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  decal: Types.ObjectId;

  @Prop({
    type: Number,
    default: 0,
  })
  engine: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  rims: Types.ObjectId;

  @Prop({
    type: Number,
    default: 0,
  })
  tune_stance: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  front_bumper: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  rear_bumper: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  grill: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  hoods: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  roof_parts: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    default: null,
  })
  spoiler: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarInventoyDocument = HydratedDocument<CarInventoy>;

export const CarInventoySchema = SchemaFactory.createForClass(CarInventoy);
