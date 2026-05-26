import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({ _id: false, timestamps: false })
export class PlayerCharacter {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    required: true,
  })
  car_id: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  image_no: number;
}

@Schema({ _id: false, timestamps: false })
export class PlayerCar {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'RewardItem',
    required: true,
  })
  item_id: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  image_no: number;
}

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
    type: Number,
    required: true,
  })
  equipped_character: number;

  @Prop({
    type: [PlayerCharacter],
    required: true,
  })
  owned_character: PlayerCharacter[];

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
    type: Number,
    default: 0,
  })
  totalCarOwned: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
