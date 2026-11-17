import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import {
  DECAL_LOCATION_ORDER,
  DecalGeometryLike,
  buildEquippedDecalsFromTheme,
} from '@/modules/car-config/utils/decal-placement.util';
import { EquippedDecal } from '@/modules/car-config/schema/car-config.schema';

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

/** Equip slots Unity always receives. Missing combo pieces stay 0 or []. */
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
    eqpRims: 0,
    eqpExhaustFx: 0,
    eqpUnderglow: 0,
    eqpPlateNumber: null,
    eqpDriftTail: 0,
    eqpEngineSound: 0,
    eqpHornSound: 0,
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
    if (!field || loadout[field] !== 0) continue;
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
