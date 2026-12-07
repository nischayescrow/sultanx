import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import {
  DECAL_LOCATION_ORDER,
  DecalGeometryLike,
  buildEquippedDecalsFromTheme,
} from '@/modules/car-config/utils/decal-placement.util';
import { EquippedDecal } from '@/modules/car-config/schema/car-config.schema';
import { EMPTY_SLOT } from '@/modules/car-config/utils/slot-empty.util';

/** Catalog child already localized for the requesting player. */
export type PromoComboChild = {
  assetType: AssetType;
  assetId: number;
  name: string;
  rarity: string;
  parentAssetId?: number;
};

export type PromoCarIdentity = {
  assetId: number;
  name: string;
  rarity: string;
};

export type CarGrabStackClientItem = {
  skinAssetId: number;
  skinAssetName: string;
  skinAssetRarity: string;
  carAssetId: number;
  carAssetName: string;
  carAssetRarity: string;
  eqpDecals: EquippedDecal[];
  eqpRims: number;
  eqpExhaustFx: number;
  eqpUnderglow: number;
  eqpPlateNumber: number | null;
  eqpDriftTail: number;
  eqpEngineSound: number;
  eqpHornSound: number;
};

const ACCESSORY_FIELD = {
  [AssetType.RIM]: 'eqpRims',
  [AssetType.EXHAUST_FX]: 'eqpExhaustFx',
  [AssetType.NEON_UNDERGLOW]: 'eqpUnderglow',
  [AssetType.NUMBER_PLATE_NUMBER]: 'eqpPlateNumber',
  [AssetType.DRIFT_TRAIL]: 'eqpDriftTail',
  [AssetType.ENGINE_SOUND]: 'eqpEngineSound',
  [AssetType.HORN_SOUND]: 'eqpHornSound',
} as const;

type AccessoryField = (typeof ACCESSORY_FIELD)[keyof typeof ACCESSORY_FIELD];

function accessoryField(assetType: AssetType): AccessoryField | undefined {
  if (assetType in ACCESSORY_FIELD) {
    return ACCESSORY_FIELD[assetType as keyof typeof ACCESSORY_FIELD];
  }
  return undefined;
}

/**
 * Equip slots Unity always receives. Missing combo pieces stay empty: -1
 * (BF9: asset id 0 is a real item), no plate (null) or [].
 */
export function emptyCarGrabLoadout(): Pick<
  CarGrabStackClientItem,
  | 'eqpDecals'
  | 'eqpRims'
  | 'eqpExhaustFx'
  | 'eqpUnderglow'
  | 'eqpPlateNumber'
  | 'eqpDriftTail'
  | 'eqpEngineSound'
  | 'eqpHornSound'
> {
  return {
    eqpDecals: [],
    eqpRims: EMPTY_SLOT,
    eqpExhaustFx: EMPTY_SLOT,
    eqpUnderglow: EMPTY_SLOT,
    eqpPlateNumber: null,
    eqpDriftTail: EMPTY_SLOT,
    eqpEngineSound: EMPTY_SLOT,
    eqpHornSound: EMPTY_SLOT,
  };
}

/**
 * Builds one spawn-ready stack item from a combo's children.
 * The first skin and the first of each accessory win. Missing pieces use defaults.
 */
export function resolvePromoCarFromCombo(input: {
  children: readonly PromoComboChild[];
  carModel: PromoCarIdentity | null;
  decalGeometry: readonly DecalGeometryLike[];
}): CarGrabStackClientItem {
  const loadout = emptyCarGrabLoadout();
  const decalAssetIds: number[] = [];
  let skin: PromoComboChild | undefined;
  let carChild: PromoComboChild | undefined;

  for (const child of input.children) {
    if (child.assetType === AssetType.CAR_SKIN) {
      if (!skin) skin = child;
      continue;
    }

    if (child.assetType === AssetType.CAR_MODEL) {
      if (!carChild) carChild = child;
      continue;
    }

    if (child.assetType === AssetType.DECAL) {
      if (decalAssetIds.length < DECAL_LOCATION_ORDER.length) {
        decalAssetIds.push(child.assetId);
      }
      continue;
    }

    const field = accessoryField(child.assetType);
    // the first piece of each slot wins (an asset-0 piece too); a combo
    // plate is not put on the promo car (as before BF9)
    if (!field || field === 'eqpPlateNumber' || loadout[field] !== EMPTY_SLOT)
      continue;
    loadout[field] = child.assetId;
  }

  if (decalAssetIds.length > 0) {
    loadout.eqpDecals = buildEquippedDecalsFromTheme(
      decalAssetIds,
      input.decalGeometry,
    );
  }

  const car = input.carModel ?? identityFromChild(carChild);

  return {
    skinAssetId: skin?.assetId ?? 0,
    skinAssetName: skin?.name ?? '',
    skinAssetRarity: skin?.rarity ?? '',
    carAssetId: car?.assetId ?? skin?.parentAssetId ?? 0,
    carAssetName: car?.name ?? '',
    carAssetRarity: car?.rarity ?? '',
    ...loadout,
  };
}

function identityFromChild(
  child: PromoComboChild | undefined,
): PromoCarIdentity | null {
  if (!child) return null;
  return {
    assetId: child.assetId,
    name: child.name,
    rarity: child.rarity,
  };
}
