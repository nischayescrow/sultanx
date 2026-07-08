import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { GameMetaData } from '@/modules/gameData/schemas/gameData.schema';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export const OwnedAssetField: Record<string, string> = {
  equipped_avatarFrame: 'ownAvatarFrames',
  equipped_character: 'ownCharacters',
  equipped_nameFrame: 'ownNameFrames',
  equipped_title: 'ownTitles',
  equipped_badges: 'ownBadges',
  equipped_car: 'ownCars',
};

export const EquipAssetField: Record<string, string> = {
  equipped_avatarFrame: 'eqpAvatarFrame',
  equipped_character: 'eqpCharacter',
  equipped_nameFrame: 'eqpNameFrame',
  equipped_title: 'eqpTitle',
  equipped_badges: 'eqpBadges',
  equipped_car: 'eqpCar',
};

export const OwnAssetFieldName: Record<string, string> = {
  photo_frame: 'ownAvatarFrames',
  character: 'ownCharacters',
  name_frame: 'ownNameFrames',
  player_title: 'ownTitles',
  badge: 'ownBadges',
  car_model: 'ownCars',
  decal: 'ownDecals',
  decal_pack: 'ownDecals',
  rim: 'ownRims',
  car_skin: 'ownCarSkins',
};

@Schema({ _id: false, timestamps: false })
export class PlayerAsset {
  @Prop({
    type: String,
    enum: AssetType,
    required: true,
  })
  assetType: AssetType;

  @Prop({
    type: Number,
    required: true,
  })
  assetId: number;

  @Prop({
    type: LocalizedText,
    required: false,
    default: undefined,
  })
  assetName?: LocalizedText;

  @Prop({ type: GameMetaData, default: undefined, required: false })
  assetMetaData?: GameMetaData;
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

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownDecals: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownRims: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCarSkins: PlayerAsset[];

  createdAt: Date;
  updatedAt: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
