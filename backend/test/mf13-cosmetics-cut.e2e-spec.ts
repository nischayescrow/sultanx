/**
 * MF13 cosmetics cut against the development Mongo (GDD 2026-11-16):
 * - level_rewards: the served table names no stamp / emote / companion; L1,
 *   23, 30, 39, 40, 46 are Decals, L9 a Sticker, L45 the Royal Drift Trail
 *   (GET /playerlevel/findall; a stored pre-11-16 version is read upgraded);
 * - rank: Ameer's first promotion grants DEC-041 (a Decal shown on the car);
 * - Starter Stickers: a new guest owns STK-S01…S12 with S01–S05 in the 5
 *   slots (GET /inventory/user/stickers); an account with no stickers gets
 *   the same grant once (backfill), an existing loadout is never overwritten.
 * The in-match sticker send has no server path (Vivox room text channel,
 * G07), so its 1 per 2 s limit is client-side (EditMode test, not here).
 * Guests and their grants are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=mf13-cosmetics-cut
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RankRewardService } from '../src/modules/reward-grant/rank-reward.service';
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';

const STARTER = Array.from(
  { length: 12 },
  (_, i) => `STK-S${String(i + 1).padStart(2, '0')}`,
);
const EQUIPPED = STARTER.slice(0, 5);

describe('MF13 cosmetics cut (e2e)', () => {
  let h: E2eHarness;
  let fresh: GuestSession;
  let legacy: GuestSession;
  let ameer: GuestSession;
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const inventory = () => h.connection.collection('player-inventory');
  const stickers = (s: GuestSession) =>
    request(h.server)
      .get('/inventory/user/stickers')
      .set(h.authHeader(s.accessToken));

  beforeAll(async () => {
    h = await createE2eHarness();
    fresh = await h.auth('mf13-fresh');
    legacy = await h.auth('mf13-legacy');
    ameer = await h.auth('mf13-ameer');
  }, 180000);

  afterAll(async () => {
    await closeHarness(h);
  }, 180000);

  it('level table: no stamps / emotes / companion; Decals, L9 Sticker, L45 Royal Drift Trail', async () => {
    const res = await request(h.server)
      .get('/playerlevel/findall')
      .set(h.authHeader(fresh.accessToken));
    expect(res.status).toBe(200);
    const rows = res.body.data as Record<string, unknown>[];
    expect(rows).toHaveLength(50);
    const cats = new Set(rows.map((r) => r.category));
    for (const gone of ['post_match_stamp', 'character_emote', 'companion']) {
      expect(cats.has(gone)).toBe(false);
    }
    for (const level of [1, 23, 30, 39, 40, 46]) {
      expect(rows[level - 1]).toMatchObject({ level, category: 'decals' });
    }
    expect(rows[8]).toMatchObject({ level: 9, category: 'sticker_animated' });
    expect(rows[44]).toMatchObject({
      level: 45,
      category: 'drift_trail',
      rarity: 'royal',
    });
    expect(
      rows.some((r) => /^(STP|EMO|CMP)-/.test(String(r.item_id))),
    ).toBe(false);
  });

  it('rank: Ameer → DEC-041 (Decal on the car), once', async () => {
    const svc = h.app.get(RankRewardService);
    const first = await svc.grantRankUpItem(ameer.mongoId, PlayerRankNo.AMEER);
    const again = await svc.grantRankUpItem(ameer.mongoId, PlayerRankNo.AMEER);
    expect(first).toMatchObject({ created: true, item: { itemCode: 'DEC-041' } });
    expect(again.created).toBe(false);
    const grants = await h.connection
      .collection('reward_grants')
      .find({ userId: oid(ameer), kind: 'rank_item' })
      .toArray();
    expect(grants.map((g) => g.item.itemCode)).toEqual(['DEC-041']);
  });

  it('sign-up: a new guest owns STK-S01…S12 with S01–S05 equipped', async () => {
    const doc = await inventory().findOne({ userId: oid(fresh) });
    expect(doc).toMatchObject({ stickerCodes: STARTER, stickerSlots: EQUIPPED });
    const res = await stickers(fresh);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ owned: STARTER, equipped: EQUIPPED });
  });

  it('backfill: an account with no stickers gets the grant once; a loadout is never overwritten', async () => {
    await inventory().updateOne(
      { userId: oid(legacy) },
      { $unset: { stickerCodes: '', stickerSlots: '' } },
    );
    const first = await stickers(legacy);
    expect(first.body.data).toEqual({ owned: STARTER, equipped: EQUIPPED });

    // A Captain's own slot order (M16 equip later) stays as stored.
    const custom = ['STK-S07', null, 'STK-S01', 'STK-S12', 'STK-S03'];
    await inventory().updateOne(
      { userId: oid(legacy) },
      { $set: { stickerSlots: custom } },
    );
    const again = await stickers(legacy);
    expect(again.body.data).toEqual({ owned: STARTER, equipped: custom });

    // An empty owned list counts as "no stickers" (grant applies).
    await inventory().updateOne(
      { userId: oid(legacy) },
      { $set: { stickerCodes: [], stickerSlots: [] } },
    );
    expect((await stickers(legacy)).body.data).toEqual({
      owned: STARTER,
      equipped: EQUIPPED,
    });
  });
});
