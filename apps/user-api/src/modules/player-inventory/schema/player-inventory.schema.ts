import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  _id: false,
  timestamps: false,
  // `isNew` is reserved on Mongoose Document; we intentionally store a
  // "newly acquired" flag under the same key for the garage client contract.
  suppressReservedKeysWarning: true,
})
export class PlayerAsset {
  @Prop({ type: Number, required: true })
  assetId: number;

  @Prop({ type: Boolean, required: false, default: false })
  isNew: boolean;

  /** Set for seasonal-lease plates; omit/null for permanent ownership. */
  @Prop({ type: Date, required: false, default: null })
  expiresAt?: Date | null;

  /** Season that granted this leased plate (audit / reclaim). */
  @Prop({ type: Number, required: false, default: null })
  seasonId?: number | null;

  /**
   * Where the item came from (Garage #5 ownership record; M15): starter,
   * default, store, level_up, rank_item, season_trail, daily, mission,
   * achievement_tier, reward, kit, migration. Absent on pre-M15 rows.
   */
  @Prop({ type: String, required: false, default: undefined })
  source?: string;

  /** Date acquired (Garage #5; M15). Absent on pre-M15 rows. */
  @Prop({ type: Date, required: false, default: undefined })
  acquiredAt?: Date;

  /**
   * Number plates: the GCC country (UAE, KSA, KWT, QAT, BHR, OMN). Fixed at
   * purchase; only the shared default plate 4235 may change it (Number
   * Plate Economy #3, #5). The default plate starts on the device region's
   * GCC country, else UAE (Ashish §22 #3); null only on rows from before.
   */
  @Prop({ type: String, required: false, default: undefined })
  country?: string | null;

  /**
   * Default plate: who set `country` (default, migration, region, captain).
   * The device region may replace only `default` / `migration`.
   */
  @Prop({ type: String, required: false, default: undefined })
  countryFrom?: string;

  /**
   * Registry plates (M20; Number Plate Economy #1, #24): the plate's display,
   * "A 1212" or an Edition copy "A 007 · #23/100". The asset id is the
   * registry `plateNo`, so there is no catalog row to name it.
   */
  @Prop({ type: String, required: false, default: undefined })
  display?: string;
}

/** Owned sticker grant (source + date), keyed by its STK code (M15). */
@Schema({ _id: false, timestamps: false })
export class StickerGrant {
  @Prop({ type: String, required: true })
  code: string;

  @Prop({ type: String, required: true })
  source: string;

  @Prop({ type: Date, required: true })
  acquiredAt: Date;
}

/**
 * The identity item a VIP-only item replaced (Garage #8; M16): on a VIP lapse
 * the slot reverts to it (the VIP item stays owned, greyed out).
 */
@Schema({ _id: false, timestamps: false })
export class VipRevert {
  @Prop({ type: Number, required: false, default: null })
  nameFrame?: number | null;

  @Prop({ type: Number, required: false, default: null })
  title?: number | null;
}

/** Emote slots store owned assetIds (or null when empty). */
@Schema({ _id: false, timestamps: false })
export class EquippedPlayerEmotes {
  @Prop({ type: Number, required: false, default: null })
  '1': number | null;

  @Prop({ type: Number, required: false, default: null })
  '2': number | null;

  @Prop({ type: Number, required: false, default: null })
  '3': number | null;

  @Prop({ type: Number, required: false, default: null })
  '4': number | null;

  @Prop({ type: Number, required: false, default: null })
  '5': number | null;
}

export const EMPTY_EMOTE_SLOTS = {
  1: null,
  2: null,
  3: null,
  4: null,
  5: null,
};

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
  userId: Types.ObjectId;

  //Player identity
  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpCharacter: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCharacters: PlayerAsset[];

  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpAvatar: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownAvatars: PlayerAsset[];

  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpAvatarFrame: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownAvatarFrames: PlayerAsset[];

  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpNameFrame: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownNameFrames: PlayerAsset[];

  //Achievement title
  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpTitle: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownTitles: PlayerAsset[];

  @Prop({
    type: EquippedPlayerEmotes,
    required: false,
    default: () => ({ ...EMPTY_EMOTE_SLOTS }),
  })
  eqpPlayerEmotes: EquippedPlayerEmotes;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlayerEmotes: PlayerAsset[];

  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpVictorySpray: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownVictorySprays: PlayerAsset[];

  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpCompanion: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCompanions: PlayerAsset[];

  //Car
  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpCar: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCars: PlayerAsset[];

  //Car accessories: owned here, equipped per car in car-config.
  // eqpGlobalSkin mirrors the active car's eqpCarSkins for garage GET/PATCH.
  @Prop({ type: Number, required: false, default: null, nullable: true })
  eqpGlobalSkin: number | null;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCarSkins: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownRims: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownDecals: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownExhaustFx: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownUnderglows: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlateNumbers: PlayerAsset[];

  /** Number Plate Decorations (PDC-###; M15). Per-car equip comes with M16. */
  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlateDecorations: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownDriftTails: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownEngineSounds: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownHornSounds: PlayerAsset[];

  /**
   * Stickers owned, by GDD item code (STK-S01…S12 for everyone; MF13). Codes,
   * not catalog assetIds, until the M15 catalog has sticker rows.
   */
  @Prop({ type: [String], required: false, default: undefined })
  stickerCodes?: string[];

  /** The 5 in-match sticker slots in order: an owned code or null (Chat #11). */
  @Prop({ type: [String], required: false, default: undefined })
  stickerSlots?: (string | null)[];

  /** Source + date per owned sticker code (M15). Starter codes may be absent. */
  @Prop({ type: [StickerGrant], required: false, default: undefined })
  stickerGrants?: StickerGrant[];

  /** Items the VIP Name Frame / Title replaced (Garage #8; M16). */
  @Prop({ type: VipRevert, required: false, default: undefined })
  vipRevert?: VipRevert;

  /**
   * Rename Cards held: the RNC-001 consumable stack, the only count (Categories
   * #20 "Consumable, held in inventory"; Maulik §38/§40, M21). Written only by
   * `RenameCardStack` (+ its audit row); no default, so a missing field is 0.
   */
  @Prop({ type: Number, required: false, min: 0, default: undefined })
  renameCards?: number;

  createdAt: Date;
  updatedAt: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);

/** One inventory document per user. */
PlayerInventorySchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
