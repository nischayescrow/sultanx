import { ItemType } from '@/modules/assetData/schemas/item.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum TrxnType {
  REWARD = 'reward',
  PURCHASE = 'purchased',
}

// @Schema({ _id: false, timestamps: false })
// export class PlayerCar {
//   @Prop({
//     type: SchemaTypes.ObjectId,
//     ref: 'Car',
//     required: true,
//   })
//   car_id: Types.ObjectId;

//   @Prop({
//     type: Number,
//     required: true,
//   })
//   image_no: number;
// }

export const OwnedAssetField: Record<string, string> = {
  equipped_avatarFrame: 'owned_avatarFrame',
  equipped_character: 'owned_character',
  equipped_nameFrame: 'owned_nameFrame',
  equipped_title: 'owned_titles',
  equipped_badges: 'owned_badges',
};

export const ItemTypeAssetField: Record<string, string> = {
  photo_frame: 'owned_avatarFrame',
  character: 'owned_character',
  name_frame: 'owned_nameFrame',
  player_title: 'owned_titles',
  badge: 'owned_badges',
};

@Schema({ _id: false, timestamps: false })
export class PlayerAsset {
  @Prop({
    type: SchemaTypes.ObjectId,
    required: true,
  })
  trxn_id: Types.ObjectId;

  @Prop({
    type: String,
    enum: TrxnType,
    required: true,
  })
  trxn_type: TrxnType;
}

@Schema({ _id: false, timestamps: false })
export class EquippedBadges {
  @Prop({ type: PlayerAsset, required: false, default: null })
  '1': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '2': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '3': PlayerAsset;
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
    unique: true,
    index: true,
  })
  user_id: Types.ObjectId;

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  equipped_avatarFrame: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  owned_avatarFrame: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  equipped_character: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  owned_character: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  equipped_nameFrame: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  owned_nameFrame: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  equipped_title: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  owned_titles: PlayerAsset[];

  @Prop({
    type: EquippedBadges,
    required: false,
    default: { 1: null, 2: null, 3: null },
  })
  equipped_badges: EquippedBadges;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  owned_badges: PlayerAsset[];

  createdAt: Date;
  updatedAt: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);

// @Prop({
//   type: SchemaTypes.ObjectId,
//   ref: 'Car',
//   required: true,
// })
// equipped_car: Types.ObjectId;

// @Prop({
//   type: [PlayerCar],
//   ref: 'Car',
//   required: true,
// })
// owned_cars: PlayerCar;
