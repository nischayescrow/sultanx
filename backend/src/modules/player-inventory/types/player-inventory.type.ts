import { PlayerAsset } from '../schema/player-inventory.schema';

/** Equipped cosmetic with optional catalog name (friend list / profile batch). */
export interface PlayerAssetLocalized {
  assetId: number;
  assetName?: string;
}

/** Equipped cosmetics used by friend list and profile batch reads. */
export interface EquippedInventoryDoc {
  eqpAvatarFrame: PlayerAssetLocalized | null;
  eqpNameFrame: PlayerAssetLocalized | null;
  eqpTitle: PlayerAssetLocalized | null;
  eqpBadges: {
    1: PlayerAssetLocalized | null;
    2: PlayerAssetLocalized | null;
    3: PlayerAssetLocalized | null;
  };
}

/** One asset as the client receives it. */
export interface PlayerAssetRes {
  assetId: number;
  assetName: string;
  isNew: boolean;
}

/** Car skins additionally carry the car they belong to. */
export interface PlayerCarSkinRes extends PlayerAssetRes {
  carAssetId: number;
}

/** A car plus its per-car loadout. */
export interface PlayerCarRes extends PlayerAssetRes {
  eqpDecals: number[];
  eqpRims: number;
  eqpCarSkins: number;
  eqpExhaustFx: number;
  eqpUnderglow: number;
  eqpPlateDeco: number;
  eqpPlateNumber: number;
  eqpDriftTail: number;
  eqpEngineSound: number;
  eqpHornSound: number;
}

export type EquippedSlotsRes = Record<string, PlayerAssetRes | null>;

/** Profile-facing slot shape: `{ [assetId]: assetName }` per slot. */
export type EquippedBadgesResType = Record<
  string,
  Record<string, string> | null
>;

export type PlayerInventoryResValue =
  | PlayerAssetRes
  | PlayerAssetRes[]
  | PlayerCarRes
  | PlayerCarRes[]
  | PlayerCarSkinRes[]
  | EquippedSlotsRes
  | null;

/** Garage payload: `equipped_*` / `owned_*` keys from the field map. */
export type PlayerInvetoryByUser = Record<string, PlayerInventoryResValue>;

/** Slot container as stored, keyed by slot number. */
export type EquippedSlots = Record<string, PlayerAsset | null>;
