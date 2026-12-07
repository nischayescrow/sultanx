/**
 * BF35 · GDD 2026-12-02 (Garage System › Starter Loadout + Equip Slots;
 * Categories #3 / #4; Store Catalog › Player Identity):
 * - a new account owns and equips PHO-S01 Default Photo + PFR-S01 Default
 *   Frame (photo 901 / photo frame 901);
 * - Photo / Photo Frame are never empty: the Garage refuses to empty them, and
 *   every read sends the starter ids (never -1) with their art keys;
 * - the starter items and the retired NFR-001 Classic Line are not for sale.
 *
 * Needs migration 20261202120000-bf35StarterPhotoFrame on the target DB for
 * the catalog-row checks (the grant itself works from the catalog JSON).
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf35-starter-photo-frame --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

const PHOTO = 901;
const FRAME = 901;

describe('BF35 starter photo / frame (e2e)', () => {
  let h: E2eHarness;

  beforeAll(async () => {
    h = await createE2eHarness();
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  });

  const get = async (s: GuestSession, path: string) => {
    const res = await request(h.server)
      .get(path)
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    return res.body.data;
  };

  it('a new guest owns and equips PHO-S01 + PFR-S01', async () => {
    const s = await h.auth();
    const inv = await get(s, '/inventory/user');
    expect(inv.owned_avatars).toContainEqual(
      expect.objectContaining({ assetId: PHOTO, itemCode: 'PHO-S01' }),
    );
    expect(inv.owned_avatarFrame).toContainEqual(
      expect.objectContaining({ assetId: FRAME, itemCode: 'PFR-S01' }),
    );
    expect(inv.equipped_avatar).toBe(PHOTO);
    expect(inv.equipped_avatarFrame).toBe(FRAME);

    const loadout = await get(s, '/inventory/user/loadout');
    expect(loadout.identity).toMatchObject({ photo: PHOTO, photoFrame: FRAME });
    expect(loadout.blankArt).toEqual({
      photo: 'profile_100',
      photoFrame: 'frame_01',
    });

    const items = (await get(s, '/inventory/user/items')) as {
      items: { itemCode: string; equipped: boolean }[];
    };
    const list = Array.isArray(items) ? items : items.items;
    for (const code of ['PHO-S01', 'PFR-S01'])
      expect(list).toContainEqual(
        expect.objectContaining({ itemCode: code, equipped: true }),
      );
  });

  it('the profile read sends the starter ids (never -1) and their art keys', async () => {
    const s = await h.auth();
    const p = await get(s, `/profile/${s.playerId}`);
    expect([p.photo_id, p.photo_frame_id]).toEqual([PHOTO, FRAME]);
    expect(p.blank_art).toEqual({
      photo: 'profile_100',
      photo_frame: 'frame_01',
    });
  });

  it('Photo / Photo Frame can not be emptied', async () => {
    const s = await h.auth();
    for (const slot of ['photo', 'photoFrame']) {
      const res = await request(h.server)
        .patch('/inventory/user/equip')
        .set(h.authHeader(s.accessToken))
        .send({ slot, assetId: null });
      expect(res.status).toBe(400);
    }
    const loadout = await get(s, '/inventory/user/loadout');
    expect(loadout.identity).toMatchObject({ photo: PHOTO, photoFrame: FRAME });
  });

  it('PHO-S01 / PFR-S01 and the retired NFR-001 are never sold', async () => {
    const rows = await h.connection
      .collection('assetData')
      .find({ 'metaData.itemCode': { $in: ['PHO-S01', 'PFR-S01', 'NFR-001'] } })
      .project({ metaData: 1 })
      .toArray();
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.metaData.hidden).toBe(true);
      expect(r.metaData.neverSold).toBe(true);
    }
  });
});
