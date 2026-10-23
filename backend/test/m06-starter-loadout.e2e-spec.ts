/**
 * M06 onboarding (Session 1):
 * - Garage › Starter Loadout, decision A4: a new account owns and equips the
 *   hidden starter items NFR-S01 "Starter Line" + TTL-S01 "Starter Captain";
 *   an existing account is not back-filled.
 * - Onboarding 0:10 / Settings R2: the FTU-03 pick (Steering wheel = 0,
 *   Tap buttons = 1) is the saved Settings default and survives a re-login.
 *
 * Needs migration 20261023052211-m06StarterLoadout on the target DB.
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m06-starter-loadout --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RedisService } from '../src/modules/redis/redis.service';

type GarageAsset = { assetId: number; assetName: string; itemCode?: string };
type Garage = {
  owned_nameFrame: GarageAsset[];
  owned_titles: GarageAsset[];
  equipped_nameFrame: number | null;
  equipped_title: number | null;
};

const STARTER_FRAME = 10;
const STARTER_TITLE = 46;

describe('M06 starter loadout + control scheme (e2e)', () => {
  let h: E2eHarness;
  let redis: RedisService;

  const garage = async (s: GuestSession) => {
    const res = await request(h.server)
      .get('/inventory/user')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    return res.body.data as Garage;
  };

  const settings = async (s: GuestSession) => {
    const res = await request(h.server)
      .get('/game-setting/user')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    return res.body.data as {
      id: string;
      controls: { gameControlType: number };
    };
  };

  const setScheme = (s: GuestSession, id: string, scheme: number) =>
    request(h.server)
      .patch(`/game-setting/update/${id}`)
      .set(h.authHeader(s.accessToken))
      .send({ controls: { gameControlType: scheme } });

  beforeAll(async () => {
    h = await createE2eHarness();
    redis = h.app.get(RedisService);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  });

  it('a new guest owns and equips NFR-S01 + TTL-S01', async () => {
    const s = await h.auth();
    const g = await garage(s);

    expect(g.owned_nameFrame).toContainEqual(
      expect.objectContaining({
        assetId: STARTER_FRAME,
        assetName: 'Starter Line',
        itemCode: 'NFR-S01',
      }),
    );
    expect(g.owned_titles).toContainEqual(
      expect.objectContaining({
        assetId: STARTER_TITLE,
        assetName: 'Starter Captain',
        itemCode: 'TTL-S01',
      }),
    );
    expect(g.equipped_nameFrame).toBe(STARTER_FRAME);
    expect(g.equipped_title).toBe(STARTER_TITLE);
  });

  it('the starter items are not for sale (no store row)', async () => {
    const refs = await h.connection
      .collection('assetData')
      .find({ 'metaData.itemCode': { $in: ['NFR-S01', 'TTL-S01'] } })
      .project({ _id: 1, metaData: 1 })
      .toArray();
    expect(refs).toHaveLength(2);
    for (const ref of refs) expect(ref.metaData.hidden).toBe(true);

    // A store row needs a gameData row; the starter items have none.
    const gameDataIds = await h.connection
      .collection('gameData')
      .distinct('_id', { assetRefId: { $in: refs.map((r) => r._id) } });
    expect(gameDataIds).toHaveLength(0);
    const storeRows = await h.connection
      .collection('store')
      .countDocuments({ gameDataId: { $in: gameDataIds } });
    expect(storeRows).toBe(0);
  });

  it('an existing account is not back-filled on re-login', async () => {
    const label = `m06-existing-${Math.random().toString(36).slice(2, 8)}`;
    const first = await h.auth(label);

    // Pre-M06 account: no starter items, Classic Line / first title equipped.
    await h.connection
      .collection('player-inventory')
      .updateOne({ userId: new Types.ObjectId(first.mongoId) }, {
        $pull: {
          ownNameFrames: { assetId: STARTER_FRAME },
          ownTitles: { assetId: STARTER_TITLE },
        },
        $set: { eqpNameFrame: 0, eqpTitle: 0 },
      } as never);
    await Promise.all([
      redis.del(`playerInventoryData:user:mongo:${first.mongoId}`),
      redis.delLangKeys(`playerInventoryData:user:${first.mongoId}`),
    ]);

    const again = await h.auth(label);
    expect(again.mongoId).toBe(first.mongoId);

    const g = await garage(again);
    expect(g.owned_nameFrame.map((a) => a.assetId)).not.toContain(
      STARTER_FRAME,
    );
    expect(g.owned_titles.map((a) => a.assetId)).not.toContain(STARTER_TITLE);
    expect(g.equipped_nameFrame).toBe(0);
    expect(g.equipped_title).toBe(0);
  });

  it('saves the FTU-03 scheme as the Settings default and keeps it after re-login', async () => {
    const label = `m06-scheme-${Math.random().toString(36).slice(2, 8)}`;
    const s = await h.auth(label);
    const before = await settings(s);
    expect(before.controls.gameControlType).toBe(0);

    const tap = await setScheme(s, before.id, 1);
    expect(tap.status).toBe(200);
    expect((await settings(s)).controls.gameControlType).toBe(1);

    const again = await h.auth(label);
    expect((await settings(again)).controls.gameControlType).toBe(1);

    const wheel = await setScheme(again, before.id, 0);
    expect(wheel.status).toBe(200);
    expect((await settings(again)).controls.gameControlType).toBe(0);
  });

  it('rejects tilt (2), which is not a GDD scheme', async () => {
    const s = await h.auth();
    const { id } = await settings(s);

    const res = await setScheme(s, id, 2);
    expect(res.status).toBe(400);
    expect((await settings(s)).controls.gameControlType).toBe(0);
  });
});
