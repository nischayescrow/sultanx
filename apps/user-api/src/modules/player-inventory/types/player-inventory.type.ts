import type { PlateTag } from '../plate-tier';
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
  /** Registry plates (M20): the plate text, code + number ("A 786"). */
  display?: string;
  /** Build photos: their pack id and name (PHO-001 Desert Pack …). */
  packCode?: string;
  packName?: string;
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
  /** Default plate only: default, migration, region or captain. */
  countryFrom?: string | null;
  defaultPlate?: boolean;
  /**
   * Number plates only: the tag word worked out by the server (Number Plate
   * Economy #29 + `plate_tiers`): Crown, Edition, Default, Prestige, Heritage,
   * Short, Pattern, Classic or Standard; null for free text that is no Crown name.
   */
  tier?: PlateTag | null;
  /** Build photos only: their pack id and name (PHO-001 Desert Pack …). */
  packCode?: string;
  packName?: string;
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

/** Per-car slots: -1 = empty, asset id 0 is a real item (BF9). */
export interface PlayerCarThemeLoadout {
  eqpDecals: EquippedDecal[];
  eqpRims: number;
  eqpExhaustFx: number;
  eqpUnderglow: number;
  eqpPlateNumber: number | null;
  eqpDriftTail: number;
  eqpEngineSound: number;
  eqpHornSound: number;
  eqpPlateDecoration: number;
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

/** One decal zone on a car (Decal System; M16 `GET /inventory/user/loadout`). */
export interface GarageDecalRes {
  zone: 'front' | 'sideL' | 'sideR' | 'back';
  decalAssetId: number;
  /** 0.0–1.0 inside the zone (0.5 / 0.5 = its default centre). */
  x: number;
  y: number;
  /** 0.5–1.5 of the design's default size. */
  scale: number;
  /** Legacy painter size / rotation (SideDecalManager). */
  radius: number;
  angle: number;
  /** Mirrored left ↔ right in place (Decal System #16 Flip). */
  flipped: boolean;
}

/** Per-car accessory slots; -1 = empty (stock look), 0 is a real item (BF9). */
export interface GarageSlotsRes {
  rims: number;
  underglow: number;
  exhaust: number;
  trail: number;
  plateDeco: number;
  engine: number;
  horn: number;
  decals: GarageDecalRes[];
}

export interface GarageCarLoadoutRes extends GarageSlotsRes {
  carSkinAssetId: number;
  carModelAssetId: number | null;
  itemCode: string | null;
  /** The plate shown: an owned plate, else the shared default 4235. */
  plate: {
    assetId: number;
    isDefault: boolean;
    display: string;
    country: string | null;
    /** The plate's tag word, worked out by the server (see OwnedItemRes.tier). */
    tier: PlateTag | null;
  };
  /** Factory kit (Restore factory kit target, Car Instance & Kit #8). */
  kit: GarageSlotsRes;
}

export interface GarageLoadoutRes {
  selectedCar: {
    carSkinAssetId: number | null;
    carModelAssetId: number | null;
  };
  identity: {
    character: number | null;
    photo: number | null;
    photoFrame: number | null;
    nameFrame: number | null;
    title: number | null;
  };
  /**
   * BF11: the default blank image (admin config `starter`) an empty (null)
   * photo / photo frame shows: art keys, never items or grid cards (Garage
   * System › Starter Loadout).
   */
  blankArt: { photo: string; photoFrame: string };
  cars: GarageCarLoadoutRes[];
  stickers: { owned: string[]; equipped: (string | null)[] };
  vipActive: boolean;
}
