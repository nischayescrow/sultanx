import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum TrxnType {
  REWARD = 'reward',
  PURCHASE = 'purchased',
}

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
  userId: Types.ObjectId;

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpAvatarFrame: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownAvatarFrames: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpCharacter: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCharacters: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpNameFrame: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownNameFrames: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpTitle: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownTitles: PlayerAsset[];

  @Prop({
    type: EquippedBadges,
    required: false,
    default: { 1: null, 2: null, 3: null },
  })
  eqpBadges: EquippedBadges;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownBadges: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpCar: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCars: PlayerAsset[];

  createdAt: Date;
  updatedAt: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
