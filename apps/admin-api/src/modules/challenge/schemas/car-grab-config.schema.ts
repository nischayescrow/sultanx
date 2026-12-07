import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum CarGrabConfigStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

/** Where a stack entry's car package is loaded from. Store is reserved for later. */
export enum CarGrabStackSource {
  GAME_DATA = 'gameData',
  STORE = 'store',
}

@Schema({ _id: false })
export class CarGrabStackEntry {
  @Prop({
    type: String,
    enum: CarGrabStackSource,
    required: true,
  })
  source: CarGrabStackSource;

  /** gameData combo id today. Store item id when source is store. */
  @Prop({ type: String, required: true, trim: true })
  sourceId: string;
}

export const CarGrabStackEntrySchema =
  SchemaFactory.createForClass(CarGrabStackEntry);

/**
 * One published Drift Club car-grab setup.
 * Admin inserts a new document per version. The user API reads the latest active row.
 */
@Schema({
  collection: 'carGrabConfigs',
  timestamps: true,
})
export class CarGrabConfig {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
  })
  gameMode: Types.ObjectId;

  /** Admin-assigned version. Higher active version is the one served. */
  @Prop({ type: Number, required: true, min: 1 })
  configVersion: number;

  /**
   * active is the enabled config served to Unity.
   * inactive is disabled and is not returned.
   * Only one config per game mode may be active.
   */
  @Prop({
    type: String,
    enum: CarGrabConfigStatus,
    required: true,
    default: CarGrabConfigStatus.INACTIVE,
  })
  status: CarGrabConfigStatus;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  minPlayers: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  everyNthChallenge: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  announcementLeadSeconds: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  previousWinnerDelaySeconds: number;

  @Prop({ type: LocalizedText, required: false, default: null })
  announcementText?: LocalizedText | null;

  /** Ordered promo list. Array order is the room's cycle order. */
  @Prop({ type: [CarGrabStackEntrySchema], required: true, default: [] })
  stack: CarGrabStackEntry[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarGrabConfigDocument = HydratedDocument<CarGrabConfig>;

export const CarGrabConfigSchema = SchemaFactory.createForClass(CarGrabConfig);

CarGrabConfigSchema.index(
  { gameMode: 1, configVersion: 1 },
  { unique: true, name: 'gameMode_1_configVersion_1_unique' },
);

CarGrabConfigSchema.index(
  { gameMode: 1, status: 1, configVersion: -1 },
  { name: 'gameMode_1_status_1_configVersion_-1' },
);
