import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum GameDataSource {
  DEFAULT_SYSTEM = 0,
  STORE_SYSTEM = 1,
  REWARD_SYSTEM = 2,
}

/** Empty placeholder — catalog relations live on AssetData.metaData. */
@Schema({ _id: false })
export class GameMetaData {}

@Schema({ _id: false })
export class GameDataComboItem {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'AssetData', required: true })
  assetRefId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1 })
  quantity: number;
}

@Schema({ collection: 'gameData', timestamps: true })
export class GameData {
  @Prop({ type: Number, enum: GameDataSource, required: true, index: true })
  source: GameDataSource;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'AssetData',
    required: true,
    index: true,
  })
  assetRefId: Types.ObjectId;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Boolean, default: false })
  isConsumable: boolean;

  @Prop({ type: Boolean, default: false })
  isTradable: boolean;

  @Prop({ type: Date, default: null })
  expiresAt: Date | null;

  @Prop({ type: GameMetaData, default: {} })
  metaData: GameMetaData;

  @Prop({ type: [GameDataComboItem], default: undefined })
  comboItems?: GameDataComboItem[];

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type GameDataDocument = HydratedDocument<GameData>;
export const GameDataSchema = SchemaFactory.createForClass(GameData);
