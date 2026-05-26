import { RewardTrnx } from '@/modules/reward-transaction/schemas/reward-transaction.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({ _id: false, timestamps: false })
export class PlayerCar {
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
export class PlayerItem {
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

  equipped_avatarFrame: PlayerItem;
  owned_avatarFrame: PlayerItem[];

  equipped_character: PlayerItem;
  owned_character: PlayerItem[];

  equipped_nameFrame: PlayerItem;
  owned_nameFrame: PlayerItem[];

  equipped_title: RewardTrnx;
  owned_titles: RewardTrnx[];

  equipped_badges: RewardTrnx[]; // 1 2 3 must be in order user selected
  owned_badges: RewardTrnx[];

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    required: true,
  })
  equipped_car: Types.ObjectId;

  @Prop({
    type: [PlayerCar],
    ref: 'Car',
    required: true,
  })
  owned_cars: PlayerCar;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
