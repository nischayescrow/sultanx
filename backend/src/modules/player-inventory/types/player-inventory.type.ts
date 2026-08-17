import { AssetRarity } from '@/modules/assetData/schemas/assetData.schema';
import {
  CarThemeLoadout,
  EquippedDecal,
} from '@/modules/car-config/schema/car-config.schema';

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
}

/** One owned asset as the client receives it. */
export interface PlayerAssetRes {
  assetId: number;
  assetUniqueId: string;
  assetName: string;
  assetRarity: AssetRarity;
  isNew?: boolean;
}

export interface PlayerCarThemeLoadout {
  eqpDecals: EquippedDecal[];
  eqpRims: number;
  eqpExhaustFx: number;
  eqpUnderglow: number;
  eqpPlateNumber: number;
  eqpDriftTail: number;
  eqpEngineSound: number;
  eqpHornSound: number;
}

/** Car skins carry their independent current and reset loadouts. */
export interface PlayerCarSkinRes
  extends PlayerAssetRes,
    PlayerCarThemeLoadout {
  carAssetId: number;
  defaultConfig: CarThemeLoadout;
}

/** Car models now expose catalog identity only. */
export type PlayerCarRes = PlayerAssetRes;

/** Slot container response: slot -> owned assetId (or null). */
export type EquippedSlotsRes = Record<string, number | null>;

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
