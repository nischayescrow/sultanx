import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'player-inventory',
  timestamps: true,
})
export class PlayerInventory {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    // ref: 'MatchHistory',
    default: null,
  })
  equipped_avatar: Types.ObjectId;

  @Prop({
    type: [SchemaTypes.ObjectId],
    default: [],
  })
  owned_avatars: Types.ObjectId[];

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    required: true,
  })
  equipped_car_id: Types.ObjectId;

  @Prop({
    type: [SchemaTypes.ObjectId],
    ref: 'Car',
    required: true,
  })
  owned_car_ids: Types.ObjectId[];

  @Prop({
    type: [SchemaTypes.ObjectId],
    default: [],
  })
  badges: Types.ObjectId[];

  @Prop({
    type: [SchemaTypes.ObjectId],
    default: [],
  })
  achievements: Types.ObjectId[];

  @Prop({
    type: Number,
    default: 0,
  })
  totalCarOwned: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    default: null,
  })
  favourite_car_id: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
