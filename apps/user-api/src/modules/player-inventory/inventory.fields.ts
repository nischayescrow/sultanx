import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { CarConfig } from '@/modules/car-config/schema/car-config.schema';
import { PlayerInventory } from './schema/player-inventory.schema';
import { PlayerInventoryByUser } from './types/player-inventory.type';

export type OwnFieldName = Extract<keyof PlayerInventory, `own${string}`>;
export type EqpFieldName = Extract<keyof PlayerInventory, `eqp${string}`>;
export type CarSlotName =
  | Extract<keyof CarConfig, `eqp${string}`>
  | 'eqpCarSkins';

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
  /** The car slot holds a list (equipped decal placements) rather than one id. */
  multi?: boolean;
  /** Only equippable on the car declared by catalog metaData.parentAssetId. */
  carBound?: boolean;
  /** New inventories auto-equip owned defaults here. */
  defaultEquip?: boolean;
  /** Response key for the owned list. */
  resOwn: string;
  /** Response key for the equipped asset, when equipping is global. */
  resEqp?: string;
}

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
    defaultEquip: true,
    resOwn: 'owned_titles',
    resEqp: 'equipped_title',
  },
  {
    type: AssetType.EMOTE,
    own: 'ownPlayerEmotes',
    eqp: 'eqpPlayerEmotes',
    slots: EMOTE_SLOTS,
    defaultEquip: true,
    resOwn: 'owned_playerEmotes',
    resEqp: 'equipped_playerEmotes',
  },
  {
    type: AssetType.POST_MATCH_STAMP,
    own: 'ownVictorySprays',
    eqp: 'eqpVictorySpray',
    defaultEquip: true,
    resOwn: 'owned_victorySprays',
    resEqp: 'equipped_victorySpray',
  },
  {
    type: AssetType.COMPANION,
    own: 'ownCompanions',
    eqp: 'eqpCompanion',
    defaultEquip: true,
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

  //Car accessories: owned in inventory, equipped per car in car-config.
  // Car skins also expose a garage-global pointer (eqpGlobalSkin).
  {
    type: AssetType.CAR_SKIN,
    own: 'ownCarSkins',
    eqp: 'eqpGlobalSkin',
    car: 'eqpCarSkins',
    carBound: true,
    resOwn: 'owned_carSkins',
    resEqp: 'equipped_globalSkin',
  },
  {
    type: AssetType.RIM,
    own: 'ownRims',
    car: 'eqpRims',
    resOwn: 'owned_rims',
  },
  {
    type: AssetType.DECAL,
    own: 'ownDecals',
    car: 'eqpDecals',
    multi: true,
    resOwn: 'owned_decals',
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
    type: AssetType.NUMBER_PLATE_NUMBER,
    own: 'ownPlateNumbers',
    car: 'eqpPlateNumber',
    resOwn: 'owned_plateNumbers',
  },
  {
    // M15: owned only; the per-car Plate Decoration slot comes with M16.
    type: AssetType.PLATE_DECORATION,
    own: 'ownPlateDecorations',
    car: 'eqpPlateDecoration',
    resOwn: 'owned_plateDecorations',
  },
  {
    type: AssetType.DRIFT_TRAIL,
    own: 'ownDriftTails',
    car: 'eqpDriftTail',
    resOwn: 'owned_driftTails',
  },
  {
    type: AssetType.ENGINE_SOUND,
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

/** Inventory document `eqp*` slot -> field. */
export const FIELD_BY_EQP = new Map<EqpFieldName, InventoryField>(
  INVENTORY_FIELDS.filter((field) => field.eqp).map((field) => [
    field.eqp as EqpFieldName,
    field,
  ]),
);

/** `equipped_*` key -> field (garage GET + user equip PATCH). */
export const FIELD_BY_EQP_RES_KEY = new Map<string, InventoryField>(
  INVENTORY_FIELDS.filter((field) => field.resEqp).map((field) => [
    field.resEqp as string,
    field,
  ]),
);

/** `owned_*` response key -> field. */
export const FIELD_BY_OWN_RES_KEY = new Map<string, InventoryField>(
  INVENTORY_FIELDS.map((field) => [field.resOwn, field]),
);

/** Car-config slot name -> field, for loadout validation. */
export const FIELD_BY_CAR_SLOT = new Map<CarSlotName, InventoryField>(
  CAR_ACCESSORY_FIELDS.map((field) => [field.car as CarSlotName, field]),
);

/** Schema equip keys on the inventory document. */
export const EQUIP_DOC_KEYS = [...FIELD_BY_EQP.keys()];
/** Garage equip keys (GET response + UpdatePlayerInvByUserDto). */
export const EQUIP_RES_KEYS = [...FIELD_BY_EQP_RES_KEY.keys()];
export const OWN_RES_KEYS = [...FIELD_BY_OWN_RES_KEY.keys()];
export const CAR_SLOT_NAMES = [...FIELD_BY_CAR_SLOT.keys()];

/** All garage GET / PATCH response keys (`owned_*` + `equipped_*`). */
export const ALL_GARAGE_RES_KEYS = [...OWN_RES_KEYS, ...EQUIP_RES_KEYS] as const;

const ALL_GARAGE_RES_KEY_SET = new Set<string>(ALL_GARAGE_RES_KEYS);

export class UnknownGarageFieldError extends Error {
  /** Thrown when `fields` query contains keys outside the garage response schema. */
  constructor(public readonly invalid: readonly string[]) {
    super(`Unknown inventory fields: ${invalid.join(', ')}`);
    this.name = 'UnknownGarageFieldError';
  }
}

/**
 * Parses `fields` query param. Returns null when omitted/blank (full payload).
 * @throws {UnknownGarageFieldError} when any token is not a garage response key.
 */
export function parseGarageFieldQuery(raw?: string): Set<string> | null {
  if (raw === undefined || raw === null || raw.trim() === '') {
    return null;
  }

  const requested = [
    ...new Set(
      raw
        .split(',')
        .map((token) => token.trim())
        .filter(Boolean),
    ),
  ];

  const invalid = requested.filter((key) => !ALL_GARAGE_RES_KEY_SET.has(key));
  if (invalid.length) {
    throw new UnknownGarageFieldError(invalid);
  }

  return new Set(requested);
}

/** Returns only the requested keys from a full garage payload. */
export function pickGarageFields(
  full: PlayerInventoryByUser,
  requested: Set<string>,
): Partial<PlayerInventoryByUser> {
  const data: Partial<PlayerInventoryByUser> = {};

  for (const key of requested) {
    if (Object.prototype.hasOwnProperty.call(full, key)) {
      data[key] = full[key];
    }
  }

  return data;
}

/**
 * Asset ids referenced by a car-config loadout value.
 * Multi slots (decals) store placement objects; other slots store one id.
 */
export function carSlotAssetIds(
  field: InventoryField,
  requested: unknown,
): number[] {
  if (field.multi) {
    if (!Array.isArray(requested)) return [];

    return requested
      .map((item) =>
        item !== null &&
        typeof item === 'object' &&
        typeof (item as { decalAssetId?: unknown }).decalAssetId === 'number'
          ? (item as { decalAssetId: number }).decalAssetId
          : null,
      )
      .filter((assetId): assetId is number => assetId !== null && assetId > 0);
  }

  return typeof requested === 'number' && requested > 0 ? [requested] : [];
}
