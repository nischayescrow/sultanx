/**
 * BF11 · Empty photo / photo frame placeholder (Garage System › Starter
 * Loadout + Equip Slots, GDD 2026-11-24) against the development Mongo and
 * Redis:
 * - BF35 (GDD 2026-12-02): a new guest owns and equips PHO-S01 / PFR-S01
 *   (photo / photo frame 901), never empty: GET /profile/:id sends 901 for
 *   both plus `blank_art` (the art keys 901 is drawn with);
 *   GET /inventory/user/loadout sends 901 and `blankArt`; another guest's
 *   friend card (GET /friends/search) carries `blank_art` next to 901;
 * - the starter name frame / title / photo / frame are real equipped items
 *   (NFR-S01 / TTL-S01 / PHO-S01 / PFR-S01), owned and listed in
 *   GET /inventory/user/items; the art keys are never an item;
 * - a config change is what the reads send (the `starter` key is stubbed on
 *   the config read, as in the M21 / daily-reward e2e, so the dev config is
 *   not changed);
 * - the config API validates the key: a good payload passes, an item id, a
 *   URL or an unknown field is refused (validate only, nothing written).
 * Guests are `bf11-*`; users and inventories are removed by the harness.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf11-blank-art --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';
import {
  STARTER_DEFAULTS,
  type StarterConfig,
} from '../src/modules/config/keys/starter.schema';
import { UserRole } from '../src/modules/user/schemas/user.schema';
import { catalogItem } from '../src/modules/catalog/catalog.data';
import {
  STARTER_FRAME_ID,
  STARTER_PHOTO_ID,
} from '../src/modules/catalog/starter-identity';

const NFR_S01 = catalogItem('NFR-S01')!.assetId!;
const TTL_S01 = catalogItem('TTL-S01')!.assetId!;

describe('BF11 blank photo / frame placeholder (e2e)', () => {
  let h: E2eHarness;
  let captain: GuestSession;
  let other: GuestSession;
  let design: GuestSession;
  let starter: StarterConfig = STARTER_DEFAULTS;
  let configSpy: jest.SpyInstance | undefined;

  const get = (s: GuestSession, url: string) =>
    request(h.server).get(url).set(h.authHeader(s.accessToken));

  beforeAll(async () => {
    h = await createE2eHarness();
    captain = await h.auth('bf11-captain');
    other = await h.auth('bf11-other');
    design = await h.auth('bf11-design');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(design.mongoId) },
        { $set: { role: UserRole.DESIGN } },
      );
    const config = h.app.get(RemoteConfigService);
    const real = config.get.bind(config) as (key: string) => Promise<unknown>;
    configSpy = jest
      .spyOn(config, 'get')
      .mockImplementation((async (key: string) =>
        key === 'starter' ? starter : real(key)) as typeof config.get);
  }, 180000);

  afterAll(async () => {
    configSpy?.mockRestore();
    await closeHarness(h);
  }, 180000);

  afterEach(() => {
    starter = STARTER_DEFAULTS;
  });

  it('a new guest: profile sends the starter photo / frame 901 + the blank_art keys (BF35)', async () => {
    const res = await get(captain, `/profile/${captain.playerId}`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect([d.photo_id, d.photo_frame_id]).toEqual([
      STARTER_PHOTO_ID,
      STARTER_FRAME_ID,
    ]);
    expect(d.name_frame_id).toBe(NFR_S01);
    expect(d.title?.id).toBe(TTL_S01);
    expect(d.blank_art).toEqual({
      photo: 'profile_100',
      photo_frame: 'frame_01',
    });
    // another Captain's profile (the Mini-Card / SOC-03 read) carries it too
    const theirs = await get(other, `/profile/${captain.playerId}`);
    expect(theirs.status).toBe(200);
    expect(theirs.body.data.blank_art).toEqual(d.blank_art);
  });

  it('the Garage loadout sends the starter photo / frame (never null, BF35) and blankArt', async () => {
    const res = await get(captain, '/inventory/user/loadout');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.identity.photo).toBe(STARTER_PHOTO_ID);
    expect(d.identity.photoFrame).toBe(STARTER_FRAME_ID);
    expect(d.identity.nameFrame).toBe(NFR_S01);
    expect(d.identity.title).toBe(TTL_S01);
    expect(d.blankArt).toEqual({
      photo: 'profile_100',
      photoFrame: 'frame_01',
    });
  });

  it('a friend card (search) carries blank_art next to the 901 ids (BF35)', async () => {
    const res = await get(other, `/friends/search?q=${captain.playerId}`);
    expect(res.status).toBe(200);
    const card = res.body.data.player;
    expect(card.player_id).toBe(captain.playerId);
    expect([card.photo_id, card.photo_frame_id]).toEqual([
      STARTER_PHOTO_ID,
      STARTER_FRAME_ID,
    ]);
    expect(card.blank_art).toEqual({
      photo: 'profile_100',
      photo_frame: 'frame_01',
    });
  });

  it('the starter name frame / title / photo / frame are owned items; the art keys are never an item (BF35)', async () => {
    const res = await get(captain, '/inventory/user/items');
    expect(res.status).toBe(200);
    const items = res.body.data.items as {
      itemCode: string | null;
      assetType: string;
      assetId: number | null;
      equipped: boolean;
    }[];
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemCode: 'NFR-S01',
          assetType: 'name_frame',
          equipped: true,
        }),
        expect.objectContaining({
          itemCode: 'TTL-S01',
          assetType: 'player_title',
          equipped: true,
        }),
      ]),
    );
    // BF35: exactly the starter photo / frame, owned and equipped
    expect(
      items
        .filter((i) => i.assetType === 'photo' || i.assetType === 'photo_frame')
        .map((i) => [i.itemCode, i.assetType, i.assetId, i.equipped])
        .sort(),
    ).toEqual(
      [
        ['PFR-S01', 'photo_frame', STARTER_FRAME_ID, true],
        ['PHO-S01', 'photo', STARTER_PHOTO_ID, true],
      ].sort(),
    );
    const text = JSON.stringify(items);
    expect(text).not.toContain('profile_100');
    expect(text).not.toContain('frame_01');
  });

  it('a config change is what the profile, loadout and friend-card reads send', async () => {
    starter = { default_photo: 'profile_100_v2', default_frame: 'frame_01_v2' };
    const [profile, loadout, search] = await Promise.all([
      get(captain, `/profile/${captain.playerId}`),
      get(captain, '/inventory/user/loadout'),
      get(other, `/friends/search?q=${captain.playerId}`),
    ]);
    expect(profile.body.data.blank_art).toEqual({
      photo: 'profile_100_v2',
      photo_frame: 'frame_01_v2',
    });
    expect(loadout.body.data.blankArt).toEqual({
      photo: 'profile_100_v2',
      photoFrame: 'frame_01_v2',
    });
    expect(search.body.data.player.blank_art).toEqual({
      photo: 'profile_100_v2',
      photo_frame: 'frame_01_v2',
    });
    // the ids never change with the art
    expect(profile.body.data.photo_id).toBe(STARTER_PHOTO_ID);
  });

  describe('config API (validate only, nothing written)', () => {
    const validate = (s: GuestSession, payload: unknown) =>
      request(h.server)
        .post('/config/admin/starter/validate')
        .send({ payload })
        .set(h.authHeader(s.accessToken));

    it('Design validates a good payload', async () => {
      const res = await validate(design, {
        default_photo: 'profile_100_v2',
        default_frame: 'frame_01',
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        valid: true,
        approval_required: null,
      });
    });

    it.each([
      [
        'an item id',
        { default_photo: 3, default_frame: 'frame_01' },
        'default_photo',
      ],
      [
        'a URL',
        {
          default_photo: 'https://cdn.example/a.png',
          default_frame: 'frame_01',
        },
        'default_photo',
      ],
      [
        'an empty frame',
        { default_photo: 'profile_100', default_frame: '' },
        'default_frame',
      ],
      ['an unknown field', { ...STARTER_DEFAULTS, item_code: 'PHO-000' }, ''],
    ])('refuses %s', async (_label, payload, path) => {
      const res = await validate(design, payload);
      expect(res.status).toBe(200);
      expect(res.body.data.valid).toBe(false);
      expect(res.body.data.issues).toEqual(
        expect.arrayContaining([expect.objectContaining({ path })]),
      );
    });

    it('a player can not read or write it', async () => {
      const res = await validate(captain, STARTER_DEFAULTS);
      expect(res.status).toBe(403);
    });
  });
});
