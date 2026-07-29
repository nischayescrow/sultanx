import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { CarConfig } from '@/modules/car-config/schema/car-config.schema';
import { PlayerInventory } from './schema/player-inventory.schema';

export type OwnFieldName = Extract<keyof PlayerInventory, `own${string}`>;
export type EqpFieldName = Extract<keyof PlayerInventory, `eqp${string}`>;
export type CarSlotName = Extract<keyof CarConfig, `eqp${string}`>;

export interface InventoryField {
  /** Catalog type granted into this category. */
  type: AssetType;
  /** Owned array on the inventory document. */
  own: OwnFieldName;
  /** Equipped field on the inventory document, when equipping is global. */
  eqp?: EqpFieldName;
  /** Equipped slot on the car-config document, when equipping is per car. */
  car?: CarSlotName;
  /** Slot numbers, when `eqp` holds a slot container instead of one asset. */
  slots?: readonly number[];
  /** The car slot holds a list of assetIds rather than one. */
  multi?: boolean;
  /** Only equippable on the car declared by the catalog compat index. */
  carBound?: boolean;
  /** New inventories equip their first default asset of this category. */
  defaultEquip?: boolean;
  /** Response key for the owned list. */
  resOwn: string;
  /** Response key for the equipped asset, when equipping is global. */
  resEqp?: string;
}

export const BADGE_SLOTS = [1, 2, 3] as const;
export const EMOTE_SLOTS = [1, 2, 3, 4, 5] as const;

export const INVENTORY_FIELDS: readonly InventoryField[] = [
  {
    type: AssetType.CHARACTER,
    own: 'ownCharacters',
    eqp: 'eqpCharacter',
    defaultEquip: true,
    resOwn: 'owned_character',
    resEqp: 'equipped_character',
  },
  {
    type: AssetType.PHOTO,
    own: 'ownAvatars',
    eqp: 'eqpAvatar',
    defaultEquip: true,
    resOwn: 'owned_avatars',
    resEqp: 'equipped_avatar',
  },
  {
    type: AssetType.PHOTO_FRAME,
    own: 'ownAvatarFrames',
    eqp: 'eqpAvatarFrame',
    defaultEquip: true,
    resOwn: 'owned_avatarFrame',
    resEqp: 'equipped_avatarFrame',
  },
  {
    type: AssetType.NAME_CARD,
    own: 'ownNameCards',
    eqp: 'eqpNameCard',
    defaultEquip: true,
    resOwn: 'owned_nameCards',
    resEqp: 'equipped_nameCard',
  },
  {
    type: AssetType.NAME_FRAME,
    own: 'ownNameFrames',
    eqp: 'eqpNameFrame',
    defaultEquip: true,
    resOwn: 'owned_nameFrame',
    resEqp: 'equipped_nameFrame',
  },
  {
    type: AssetType.PLAYER_TITLE,
    own: 'ownTitles',
    eqp: 'eqpTitle',
    resOwn: 'owned_titles',
    resEqp: 'equipped_title',
  },
  {
    type: AssetType.TITLE,
    own: 'ownPlayerTitles',
    eqp: 'eqpPlayerTitle',
    resOwn: 'owned_playerTitles',
    resEqp: 'equipped_playerTitle',
  },
  {
    type: AssetType.BADGE,
    own: 'ownBadges',
    eqp: 'eqpBadges',
    slots: BADGE_SLOTS,
    resOwn: 'owned_badges',
    resEqp: 'equipped_badges',
  },
  {
    type: AssetType.EMOTE,
    own: 'ownPlayerEmotes',
    eqp: 'eqpPlayerEmotes',
    slots: EMOTE_SLOTS,
    resOwn: 'owned_playerEmotes',
    resEqp: 'equipped_playerEmotes',
  },
  {
    type: AssetType.POST_MATCH_STAMP,
    own: 'ownVictorySprays',
    eqp: 'eqpVictorySpray',
    resOwn: 'owned_victorySprays',
    resEqp: 'equipped_victorySpray',
  },
  {
    type: AssetType.COMPANION,
    own: 'ownCompanions',
    eqp: 'eqpCompanion',
    resOwn: 'owned_companions',
    resEqp: 'equipped_companion',
  },
  {
    type: AssetType.CAR_MODEL,
    own: 'ownCars',
    eqp: 'eqpCar',
    defaultEquip: true,
    resOwn: 'owned_cars',
    resEqp: 'equipped_car',
  },

  //Car accessories: owned in inventory, equipped per car in car-config
  {
    type: AssetType.CAR_SKIN,
    own: 'ownCarSkins',
    car: 'eqpCarSkins',
    carBound: true,
    resOwn: 'ownCarSkins',
  },
  {
    type: AssetType.RIM,
    own: 'ownRims',
    car: 'eqpRims',
    resOwn: 'ownRims',
  },
  {
    type: AssetType.DECAL,
    own: 'ownDecals',
    car: 'eqpDecals',
    multi: true,
    resOwn: 'ownDecals',
  },
  {
    type: AssetType.EXHAUST_FX,
    own: 'ownExhaustFx',
    car: 'eqpExhaustFx',
    resOwn: 'owned_exhaustFx',
  },
  {
    type: AssetType.NEON_UNDERGLOW,
    own: 'ownUnderglows',
    car: 'eqpUnderglow',
    resOwn: 'owned_underglows',
  },
  {
    type: AssetType.NUMBER_PLATE_DECORATION,
    own: 'ownPlateDecos',
    car: 'eqpPlateDeco',
    resOwn: 'owned_plateDecos',
  },
  {
    type: AssetType.NUMBER_PLATE_NUMBER,
    own: 'ownPlateNumbers',
    car: 'eqpPlateNumber',
    resOwn: 'owned_plateNumbers',
  },
  {
    type: AssetType.DRIFT_TRAIL,
    own: 'ownDriftTails',
    car: 'eqpDriftTail',
    resOwn: 'owned_driftTails',
  },
  {
    type: AssetType.ENGINE_SOUND_PACK,
    own: 'ownEngineSounds',
    car: 'eqpEngineSound',
    resOwn: 'owned_engineSounds',
  },
  {
    type: AssetType.HORN_SOUND,
    own: 'ownHornSounds',
    car: 'eqpHornSound',
    resOwn: 'owned_hornSounds',
  },
] as const;

export const CAR_ACCESSORY_FIELDS: readonly InventoryField[] =
  INVENTORY_FIELDS.filter((field) => Boolean(field.car));

export const FIELD_BY_TYPE = new Map<AssetType, InventoryField>(
  INVENTORY_FIELDS.map((field) => [field.type, field]),
);

/** `equipped_*` request key -> field, for the equip DTO. */
export const FIELD_BY_EQP_RES_KEY = new Map<string, InventoryField>(
  INVENTORY_FIELDS.filter((field) => field.resEqp).map((field) => [
    field.resEqp as string,
    field,
  ]),
);

/** `owned_*` request key -> field, for markSeen. */
export const FIELD_BY_OWN_RES_KEY = new Map<string, InventoryField>(
  INVENTORY_FIELDS.map((field) => [field.resOwn, field]),
);

/** Car-config slot name -> field, for loadout validation. */
export const FIELD_BY_CAR_SLOT = new Map<CarSlotName, InventoryField>(
  CAR_ACCESSORY_FIELDS.map((field) => [field.car as CarSlotName, field]),
);

export const EQUIP_RES_KEYS = [...FIELD_BY_EQP_RES_KEY.keys()];
export const OWN_RES_KEYS = [...FIELD_BY_OWN_RES_KEY.keys()];
export const CAR_SLOT_NAMES = [...FIELD_BY_CAR_SLOT.keys()];
