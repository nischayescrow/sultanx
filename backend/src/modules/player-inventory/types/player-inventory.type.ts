import { AssetRarity } from '@/modules/assetData/schemas/assetData.schema';
import { DecalLocation } from '@/modules/car-config/schema/car-config.schema';

/** Equipped cosmetic with optional catalog name (friend list / profile batch). */
export interface PlayerAssetLocalized {
  assetId: number;
  assetName?: string;
}

/** Equipped cosmetics used by friend list and profile batch reads. */
export interface EquippedInventoryDoc {
  eqpAvatarFrame: number;
  eqpNameFrame: number;
  eqpTitle: PlayerAssetLocalized | null;
  eqpBadges: {
    1: PlayerAssetLocalized | null;
    2: PlayerAssetLocalized | null;
    3: PlayerAssetLocalized | null;
  };
}

/** One owned asset as the client receives it. */
export interface PlayerAssetRes {
  assetId: number;
  assetUniqueId: string;
  assetName: string;
  assetRarity: AssetRarity;
  isNew?: boolean;
}

/** Car skins additionally carry the car they belong to. */
export interface PlayerCarSkinRes extends PlayerAssetRes {
  carAssetId: number;
}

/** Equipped decal placement returned on each owned car. */
export interface EquippedDecalRes {
  decalAssetId: number;
  location: DecalLocation;
  radius: number;
  angle: number;
}

/** A car plus its per-car loadout (owned list only). */
export interface PlayerCarRes extends PlayerAssetRes {
  eqpDecals: EquippedDecalRes[];
  eqpRims: number;
  eqpCarSkins: number;
  eqpExhaustFx: number;
  eqpUnderglow: number;
  eqpPlateNumber: number;
  eqpDriftTail: number;
  eqpEngineSound: number;
  eqpHornSound: number;
}

/** Slot container response: slot -> owned assetId (or null). */
export type EquippedSlotsRes = Record<string, number | null>;

/** Profile-facing slot shape: `{ [assetId]: assetName }` per slot. */
export type EquippedBadgesResType = Record<
  string,
  Record<string, string> | null
>;

export type PlayerInventoryResValue =
  | number
  | PlayerAssetRes
  | PlayerAssetRes[]
  | PlayerCarRes
  | PlayerCarRes[]
  | PlayerCarSkinRes[]
  | EquippedSlotsRes
  | null;

/** Garage payload: `equipped_*` / `owned_*` keys from the field map. */
export type PlayerInvetoryByUser = Record<string, PlayerInventoryResValue>;

/** Slot container as stored: slot -> owned assetId (or null). */
export type EquippedSlots = Record<string, number | null>;
