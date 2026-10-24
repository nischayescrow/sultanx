import { AssetType } from '../assetData/schemas/assetData.schema';
import type { LevelRewardCategory } from '../config/keys/level-rewards.schema';

/**
 * Inventory asset type of each level reward category, for the legacy
 * `reward_type` field. Null where the catalog has no type yet (number plate
 * decoration, animated sticker, Rename Card: M15/M21).
 */
export const LEVEL_CATEGORY_ASSET_TYPE: Record<
  LevelRewardCategory,
  AssetType | null
> = {
  post_match_stamp: AssetType.POST_MATCH_STAMP,
  drift_trail: AssetType.DRIFT_TRAIL,
  decals: AssetType.DECAL,
  name_frame: AssetType.NAME_FRAME,
  car: AssetType.CAR_MODEL,
  player_title: AssetType.PLAYER_TITLE,
  number_plate_decoration: null,
  photo_frame: AssetType.PHOTO_FRAME,
  character_emote: AssetType.EMOTE,
  exhaust_fx: AssetType.EXHAUST_FX,
  rename_card: null,
  photo: AssetType.PHOTO,
  engine_sound_pack: AssetType.ENGINE_SOUND,
  horn_sound: AssetType.HORN_SOUND,
  sticker_animated: null,
  companion: AssetType.COMPANION,
};
