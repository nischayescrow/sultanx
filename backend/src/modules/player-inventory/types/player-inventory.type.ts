import { AssetRarity } from '@/modules/assetData/schemas/assetData.schema';
import {
  CarThemeLoadout,
  EquippedDecal,
} from '@/modules/car-config/schema/car-config.schema';
import { UserDocType } from '@/modules/user/types/user.type';

/** Equipped cosmetic with optional catalog name (friend list / profile batch). */
export interface PlayerAssetLocalized {
  assetId: number;
  assetName?: string;
}

/** Equipped cosmetics used by friend list and profile batch reads. */
export interface EquippedInventoryDoc {
  eqpAvatar: number;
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
  /** Permanent GDD item id (e.g. NFR-S01), when the catalog row has one. */
  itemCode?: string;
  isNew?: boolean;
  expiresAt?: Date | null;
  seasonId?: number | null;
  /** M15 ownership record: where the item came from (absent on old rows). */
  source?: string;
  /** M15 ownership record: date acquired (absent on old rows). */
  acquiredAt?: Date;
  /** Number plates: GCC country (null on the default plate until picked). */
  country?: string | null;
}

/** One owned item (GET /inventory/user/items; M15 ownership record). */
export interface OwnedItemRes {
  /** Permanent GDD item id; null for legacy rows without one. */
  itemCode: string | null;
  assetType: string;
  assetId: number | null;
  name: string;
  rarity: string | null;
  /** starter, default, store, level_up, rank_item, daily, … or legacy. */
  source: string;
  acquiredAt: Date | null;
  isNew: boolean;
  /** Globally equipped (character, frames, title, car, sticker slot). */
  equipped: boolean;
  /** Earned Edition badge (keeps its rarity). */
  earnedEdition: boolean;
  /** Number plates only. */
  country?: string | null;
  defaultPlate?: boolean;
}

export interface OwnedItemsRes {
  items: OwnedItemRes[];
  total: number;
  /** The driven car (server state; read by the race and the profile). */
  selectedCar: {
    carSkinAssetId: number | null;
    carModelAssetId: number | null;
    itemCode: string | null;
  };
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
  extends PlayerAssetRes, PlayerCarThemeLoadout {
  carAssetId: number;
  defaultConfig: CarThemeLoadout;
}

/** Equipped global skin on another player's profile: current loadout only. */
export type PlayerCarSkinProfileRes = Omit<PlayerCarSkinRes, 'defaultConfig'>;

/** Other-player profile: user findById fields + selected garage keys. */
export type OtherPlayerProfileDoc = Partial<UserDocType> & {
  current_XP: number;
  equipped_character: number | null;
  equipped_car: number | null;
  equipped_globalSkin: number | null;
  car_config: PlayerCarSkinProfileRes | null;
};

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
export type PlayerInventoryByUser = Record<string, PlayerInventoryResValue>;

/** Slot container as stored: slot -> owned assetId (or null). */
export type EquippedSlots = Record<string, number | null>;
