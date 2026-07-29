import { PlayerAsset } from '../schema/player-inventory.schema';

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
