import { Injectable, Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { AssetDataService, assetRefKey } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  EquippedRow,
  MatchIdentityRepository,
} from './repositories/match-identity.repository';
import {
  frameOrStarter,
  photoOrStarter,
  STARTER_FRAME_ID,
  STARTER_PHOTO_ID,
} from '../catalog/starter-identity';

/**
 * A Captain's identity on the post-match result cards (PST-01/02/03/11,
 * G06): the photo, photo frame, name frame and Player Title they had equipped
 * when the match settled, and the car selected in the Garage (Rank Rewards
 * TTL-013 "Every surface: lobby, pre-race, leaderboard, post-match"). The same
 * ids the profile / friend / ladder reads send: an empty name frame is -1
 * (BF10; 0 is a real item), an empty photo / frame reads as the starter items
 * PHO-S01 / PFR-S01 (BF35), no title / no car is null. Names come from the item master
 * (English, Phase 1).
 */
export interface StandingIdentity {
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  title: { id: number; name: string } | null;
  car: { car_id: number; skin_id: number | null; name: string } | null;
}

/** What a seat shows when nothing could be read (deleted account, read error). */
export const NO_IDENTITY: StandingIdentity = {
  // BF35: photo / frame are never empty: the starter items PHO-S01 / PFR-S01
  photo_id: STARTER_PHOTO_ID,
  photo_frame_id: STARTER_FRAME_ID,
  name_frame_id: -1,
  title: null,
  car: null,
};

function slotId(v: unknown): number {
  if (v == null || v === '') return -1;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : -1;
}

function optId(v: unknown): number | null {
  const n = slotId(v);
  return n < 0 ? null : n;
}

/** The identity of one inventory row, names filled from `names` (asset ref key → name). */
export function identityOf(
  inv: EquippedRow | undefined,
  names: Map<string, string>,
): StandingIdentity {
  if (!inv) return { ...NO_IDENTITY };
  const titleId = optId(inv.eqpTitle);
  const carId = optId(inv.eqpCar);
  return {
    photo_id: photoOrStarter(inv.eqpAvatar),
    photo_frame_id: frameOrStarter(inv.eqpAvatarFrame),
    name_frame_id: slotId(inv.eqpNameFrame),
    title:
      titleId != null
        ? {
            id: titleId,
            name: names.get(assetRefKey(AssetType.PLAYER_TITLE, titleId)) ?? '',
          }
        : null,
    car:
      carId != null
        ? {
            car_id: carId,
            skin_id: optId(inv.eqpGlobalSkin),
            name: names.get(assetRefKey(AssetType.CAR_MODEL, carId)) ?? '',
          }
        : null,
  };
}

/** The item-master refs a set of rows needs names for (titles, car models). */
export function nameRefs(
  rows: EquippedRow[],
): { assetType: AssetType; assetId: number }[] {
  const refs = new Map<string, { assetType: AssetType; assetId: number }>();
  for (const r of rows) {
    const t = optId(r.eqpTitle);
    if (t != null)
      refs.set(assetRefKey(AssetType.PLAYER_TITLE, t), {
        assetType: AssetType.PLAYER_TITLE,
        assetId: t,
      });
    const c = optId(r.eqpCar);
    if (c != null)
      refs.set(assetRefKey(AssetType.CAR_MODEL, c), {
        assetType: AssetType.CAR_MODEL,
        assetId: c,
      });
  }
  return [...refs.values()];
}

@Injectable()
export class MatchIdentityReader {
  private readonly logger = new Logger(MatchIdentityReader.name);

  constructor(
    private readonly repo: MatchIdentityRepository,
    private readonly assets: AssetDataService,
  ) {}

  /**
   * Every seat's identity (Captains and leased bots, by user id): one
   * inventory read + one item-master read. Never throws: a seat that can't be
   * read shows the blank identity (the result never fails over its cards).
   */
  async read(userIds: string[]): Promise<Map<string, StandingIdentity>> {
    const out = new Map<string, StandingIdentity>();
    const ids = [
      ...new Set(userIds.filter((id) => Types.ObjectId.isValid(id))),
    ];
    if (ids.length === 0) return out;
    let rows: EquippedRow[] = [];
    try {
      rows = await this.repo.equipped(ids);
    } catch (err) {
      this.logger.warn(`identity read failed: ${String(err)}`);
    }
    const names = new Map<string, string>();
    const refs = nameRefs(rows);
    if (refs.length > 0) {
      const docs = await this.assets
        .fetchAssets(refs)
        .catch(() => new Map<string, unknown>());
      for (const [key, doc] of docs) {
        const name = (doc as { assetName?: unknown } | undefined)?.assetName;
        if (typeof name === 'string') names.set(key, name);
      }
    }
    const byUser = new Map(rows.map((r) => [String(r.userId), r]));
    for (const id of ids) out.set(id, identityOf(byUser.get(id), names));
    return out;
  }
}
