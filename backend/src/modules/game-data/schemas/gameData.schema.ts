import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum GameDataSource {
  DEFAULT_SYSTEM = 0,
  STORE_SYSTEM = 1,
  REWARD_SYSTEM = 2,
}

@Schema({ _id: false })
export class GameDataComboItem {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'AssetData', required: true })
  assetRefId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1 })
  quantity: number;
}

@Schema({
  collection: 'gameData',
  timestamps: true,
})
export class GameData {
  @Prop({ type: Number, enum: GameDataSource, required: true })
  source: GameDataSource;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'AssetData', required: true })
  assetRefId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1 })
  quantity: number;

  @Prop({ type: Boolean, default: false })
  isConsumable: boolean;

  @Prop({ type: Boolean, default: false })
  isTradable: boolean;

  @Prop({ type: Date, default: null })
  expiresAt: Date;

  @Prop({ type: SchemaTypes.Mixed, required: false, default: undefined })
  metaData?: Record<string, any>;

  @Prop({ type: [GameDataComboItem], default: undefined })
  comboItems?: GameDataComboItem[];

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type GameDataDocument = HydratedDocument<GameData>;
export const GameDataSchema = SchemaFactory.createForClass(GameData);

/** Lookups by AssetData ref (findByAssetRefIds). */
GameDataSchema.index({ assetRefId: 1 }, { name: 'assetRefId_1' });

/** Default starter catalog: source + isActive filter. */
GameDataSchema.index(
  { source: 1, isActive: 1 },
  { name: 'source_isActive' },
);
