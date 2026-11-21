/**
 * M15 · Catalog, item master, inventory (GDD 2026-11-16) against the
 * development Mongo. Works before migration 20261116130000-m15Catalog: items
 * with no assetData row are served from the item master (catalog.items.json).
 * - a new guest gets the full starter loadout once, every row with source +
 *   date (NFR-S01, TTL-S01, CHR-001, CAR-001 + model, Starter Stickers, the
 *   default plate 4235, the L1 level reward grant); a second create / re-login
 *   adds nothing;
 * - level / rank / daily grants land in inventory with their source;
 * - never-sold and hidden flags (catalog, store list);
 * - no route credits RC from a purchase (ledger policy; M18 IAP sells RG only);
 * - the default plate is the only plate whose country changes; it starts on
 *   UAE and takes the device region's GCC country (else UAE) until a region
 *   or Captain country is set (Number Plate #3; Ashish §22 #3, 2026-11-17);
 * - the §22 #1 band-floor prices.
 * Guests and their grants are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m15-catalog-inventory
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { PlayerInventoryService } from '../src/modules/player-inventory/player-inventory.service';
import { RankRewardService } from '../src/modules/reward-grant/rank-reward.service';
import { RewardGrantService } from '../src/modules/reward-grant/reward-grant.service';
import { levelUpKey } from '../src/modules/reward-grant/level-reward.service';
import { RewardGrantKind } from '../src/modules/reward-grant/schemas/reward-grant.schema';
import { GameDataTrxnService } from '../src/modules/game-data-transaction/game-data-transaction.service';
import { AssetDataService } from '../src/modules/assetData/assetData.service';
import { GameDataSource } from '../src/modules/gameData/schemas/gameData.schema';
import { GameDataTrxnType } from '../src/modules/game-data-transaction/schemas/game-data-transaction.schema';
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  LedgerAsset,
  PURCHASE_SOURCES,
} from '../src/modules/wallet/types/wallet.type';
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';

type Item = {
  itemCode: string | null;
  assetType: string;
  assetId: number | null;
  source: string;
  acquiredAt: string | null;
  equipped: boolean;
  country?: string | null;
  countryFrom?: string | null;
  defaultPlate?: boolean;
};
type Items = {
  items: Item[];
  total: number;
  selectedCar: { carSkinAssetId: number | null; itemCode: string | null };
};

const STICKERS = Array.from(
  { length: 12 },
  (_, i) => `STK-S${String(i + 1).padStart(2, '0')}`,
);

describe('M15 catalog + inventory (e2e)', () => {
  let h: E2eHarness;
  let fresh: GuestSession;
  let grants: GuestSession;
  let saudi: GuestSession;
  let abroad: GuestSession;
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);

  const items = async (s: GuestSession) => {
    const res = await request(h.server)
      .get('/inventory/user/items')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    return res.body.data as Items;
  };
  const code = (data: Items, c: string) =>
    data.items.filter((i) => i.itemCode === c);

  beforeAll(async () => {
    h = await createE2eHarness();
    fresh = await h.auth('m15-fresh');
    grants = await h.auth('m15-grants');
    saudi = await h.auth('m15-region-sa');
    abroad = await h.auth('m15-region-us');
  }, 180000);

  afterAll(async () => {
    await closeHarness(h);
  }, 180000);

  it('new account: the full starter loadout, each item with source + date', async () => {
    const data = await items(fresh);
    for (const c of [
      'NFR-S01',
      'TTL-S01',
      'CHR-001',
      'CAR-001',
      'MDL-001',
      ...STICKERS,
    ]) {
      const rows = code(data, c);
      expect(rows).toHaveLength(1);
      expect(rows[0].source).toBe('starter');
      expect(rows[0].acquiredAt).toBeTruthy();
    }
    for (const c of ['NFR-S01', 'TTL-S01', ...STICKERS.slice(0, 5)]) {
      expect(code(data, c)[0].equipped).toBe(true);
    }
    expect(code(data, 'STK-S06')[0].equipped).toBe(false);

    const plate = data.items.filter((i) => i.defaultPlate);
    expect(plate).toEqual([
      expect.objectContaining({
        assetType: 'number_plate_number',
        assetId: 4235,
        source: 'starter',
        country: 'UAE',
        countryFrom: 'default',
      }),
    ]);
    // The driven car is server state (M09 profile / race read it).
    expect(data.selectedCar.carSkinAssetId).not.toBeNull();
    expect(data.items.every((i) => i.acquiredAt)).toBe(true);

    // L1 level reward (a Decal; placeholder id until Ashish names it).
    const l1 = await h.connection
      .collection('reward_grants')
      .find({ grantKey: levelUpKey(fresh.mongoId, 1) })
      .toArray();
    expect(l1).toHaveLength(1);
    expect(l1[0].item.itemCode).toMatch(/^DEC-/);
    expect(['pending_catalog', 'granted']).toContain(l1[0].item.status);
  });

  it('twice = no duplicates (second create, second L1 grant, re-login)', async () => {
    const before = await items(fresh);
    const inv = h.app.get(PlayerInventoryService);
    await expect(inv.create(fresh.mongoId)).rejects.toThrow();
    await inv.grantStartLevelReward(fresh.mongoId);
    const again = await h.auth('m15-fresh');
    expect(again.mongoId).toBe(fresh.mongoId);

    // Re-login rotates the session: later tests use the new token.
    fresh = again;
    const after = await items(again);
    expect(after.total).toBe(before.total);
    const keys = after.items.map(
      (i) => `${i.assetType}:${i.assetId}:${i.itemCode}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    expect(
      await h.connection
        .collection('reward_grants')
        .countDocuments({ grantKey: levelUpKey(fresh.mongoId, 1) }),
    ).toBe(1);
    expect(
      await h.connection
        .collection('player-inventory')
        .countDocuments({ userId: oid(fresh) }),
    ).toBe(1);
  });

  it('rank grant lands in inventory: Ameer → DEC-041 (source rank_item)', async () => {
    await h.app
      .get(RankRewardService)
      .grantRankUpItem(grants.mongoId, PlayerRankNo.AMEER);
    const row = code(await items(grants), 'DEC-041');
    expect(row).toEqual([
      expect.objectContaining({
        assetType: 'decal',
        assetId: 1041,
        source: 'rank_item',
      }),
    ]);
  });

  it('level grant lands in inventory: an ADM-49 item id (PDC-001) → Plate Decorations (source level_up)', async () => {
    await h.app.get(RewardGrantService).grant({
      userId: grants.mongoId,
      kind: RewardGrantKind.LEVEL_UP,
      grantKey: levelUpKey(grants.mongoId, 7),
      item: { itemCode: 'PDC-001' },
    });
    const row = code(await items(grants), 'PDC-001');
    expect(row).toEqual([
      expect.objectContaining({
        assetType: 'plate_decoration',
        source: 'level_up',
      }),
    ]);
  });

  it('daily grant lands in inventory: TRL-020 (Day 3) and sticker STK-006 (source daily)', async () => {
    const asset = h.app.get(AssetDataService);
    const trx = h.app.get(GameDataTrxnService);
    const rows = await asset.findActiveByItemCodes(['TRL-020', 'STK-006']);
    expect(rows.map((r) => r.metaData?.itemCode).sort()).toEqual([
      'STK-006',
      'TRL-020',
    ]);
    for (const r of rows) {
      await trx.grantInventoryCredits([
        {
          _id: String(new Types.ObjectId()),
          userId: grants.mongoId,
          source: GameDataSource.REWARD_SYSTEM,
          assetName: r.assetName,
          assetType: r.assetType,
          assetId: r.assetId,
          quantity: 1,
          transactionType: GameDataTrxnType.CREDIT,
          isConsumable: false,
          isTradable: false,
          grantSource: 'daily',
        },
      ]);
    }
    const data = await items(grants);
    expect(code(data, 'TRL-020')).toEqual([
      expect.objectContaining({ assetType: 'drift_trail', source: 'daily' }),
    ]);
    expect(code(data, 'STK-006')).toEqual([
      expect.objectContaining({
        assetType: AssetType.STICKER,
        source: 'daily',
      }),
    ]);
    // The MF13 sticker route keeps its shape and now lists the new sticker.
    const st = await request(h.server)
      .get('/inventory/user/stickers')
      .set(h.authHeader(grants.accessToken));
    expect(st.status).toBe(200);
    expect(st.body.data.owned).toContain('STK-006');
    expect(st.body.data.equipped).toEqual(STICKERS.slice(0, 5));
  });

  it('never-sold / hidden flags: catalog and store list', async () => {
    const get = (url: string) =>
      request(h.server).get(url).set(h.authHeader(fresh.accessToken));

    const visible = await get('/catalog');
    expect(visible.status).toBe(200);
    const codes = (
      visible.body.data as { itemCode: string; hidden: boolean }[]
    ).map((i) => i.itemCode);
    expect(codes).not.toContain('STK-S01');
    expect(codes).not.toContain('NFR-S01');
    expect(codes.some((c) => /^(EMO|STP|CMP)-/.test(c))).toBe(false);

    const all = await get('/catalog?includeHidden=true&assetType=sticker');
    const s01 = (all.body.data as Record<string, unknown>[]).find(
      (i) => i.itemCode === 'STK-S01',
    );
    expect(s01).toMatchObject({
      hidden: true,
      neverSold: true,
      free: true,
      sellable: false,
    });

    for (const c of ['TRL-021', 'DEC-041', 'CAR-004-K2', 'CAR-030']) {
      const res = await get(`/catalog/item/${c}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ neverSold: true, sellable: false });
    }
    expect((await get('/catalog/item/CAR-004')).body.data).toMatchObject({
      priceRc: 10000,
      priceRg: 1000,
      sellable: true,
      kit: ['CAR-004-K1', 'CAR-004-K2', 'CAR-004-K3'],
    });
    expect((await get('/catalog/item/NOPE-001')).status).toBe(404);

    // The store never lists a never-sold / hidden catalog item.
    for (const assetType of ['player_title', 'name_frame', 'decal']) {
      const res = await get(`/store/list?assetType=${assetType}`);
      if (res.status !== 200) continue;
      for (const row of res.body.data as { assetId: number }[]) {
        const item = (
          await get(`/catalog?includeHidden=true&assetType=${assetType}`)
        ).body.data.find((i: { assetId: number }) => i.assetId === row.assetId);
        if (item) expect(item.sellable).toBe(true);
      }
    }
  });

  it('no route credits RC from a purchase', async () => {
    const wallet = h.app.get(WalletService);
    const before = await h.connection
      .collection('wallet_transactions')
      .countDocuments({ userId: oid(fresh) });
    for (const source of PURCHASE_SOURCES) {
      await expect(
        wallet.grant({
          userId: fresh.mongoId,
          asset: LedgerAsset.RC,
          amount: 100,
          source,
          idempotencyKey: `m15-purchase-${source}-${fresh.mongoId}`,
        }),
      ).rejects.toThrow();
    }
    expect(
      await h.connection
        .collection('wallet_transactions')
        .countDocuments({ userId: oid(fresh) }),
    ).toBe(before);

    // M18 adds the real-money routes (/iap/packs, /iap/google/verify,
    // /iap/google/rtdn): RG packs only, never RC (the m18-iap e2e checks the
    // balances). M17's POST /store/purchase only debits (m17-store e2e).
    const routes = String(
      (
        h.app.getHttpAdapter().getInstance() as { printRoutes: () => string }
      ).printRoutes(),
    );
    expect(routes).not.toMatch(/rc[-_]?pack|buy[-_]?rc|coins?[-_]?pack/i);

    // The catalog sells no currency, XP or booster.
    const all = await request(h.server)
      .get('/catalog?includeHidden=true')
      .set(h.authHeader(fresh.accessToken));
    expect(
      (all.body.data as { assetType: string | null }[]).filter((i) =>
        ['currency', 'xp', 'combo'].includes(String(i.assetType)),
      ),
    ).toEqual([]);
  });

  it('default plate 4235: country set by the Captain; unknown country refused', async () => {
    const patch = (country: string) =>
      request(h.server)
        .patch('/inventory/user/plate-country')
        .set(h.authHeader(fresh.accessToken))
        .send({ country });

    const ok = await patch('KSA');
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ assetId: 4235, country: 'KSA' });
    expect(
      (await items(fresh)).items.find((i) => i.defaultPlate)?.country,
    ).toBe('KSA');

    expect((await patch('UAE')).status).toBe(200);
    expect((await patch('XX')).status).toBe(400);
    expect(
      (await items(fresh)).items.find((i) => i.defaultPlate)?.country,
    ).toBe('UAE');

    // A Captain's pick is never replaced by the device region.
    const region = await request(h.server)
      .patch('/inventory/user/plate-country/region')
      .set(h.authHeader(fresh.accessToken))
      .send({ region: 'SA' });
    expect(region.status).toBe(200);
    expect(region.body.data).toEqual({
      assetId: 4235,
      country: 'UAE',
      applied: false,
    });
  });

  const sendRegion = (s: GuestSession, region: unknown) =>
    request(h.server)
      .patch('/inventory/user/plate-country/region')
      .set(h.authHeader(s.accessToken))
      .send({ region });
  const plateOf = async (s: GuestSession) =>
    (await items(s)).items.find((i) => i.defaultPlate);

  it('device region at sign-up: GCC region → that country, once (Number Plate #3)', async () => {
    expect(await plateOf(saudi)).toMatchObject({
      country: 'UAE',
      countryFrom: 'default',
    });
    const first = await sendRegion(saudi, 'ar-SA');
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({
      assetId: 4235,
      country: 'KSA',
      applied: true,
    });
    expect(await plateOf(saudi)).toMatchObject({
      country: 'KSA',
      countryFrom: 'region',
    });
    // Next login from another region: the country is no longer a default.
    const again = await sendRegion(saudi, 'AE');
    expect(again.body.data).toEqual({
      assetId: 4235,
      country: 'KSA',
      applied: false,
    });
    // The Captain can still change it, free, any time.
    const pick = await request(h.server)
      .patch('/inventory/user/plate-country')
      .set(h.authHeader(saudi.accessToken))
      .send({ country: 'OMN' });
    expect(pick.status).toBe(200);
    expect(await plateOf(saudi)).toMatchObject({
      country: 'OMN',
      countryFrom: 'captain',
    });
  });

  it('non-GCC or unknown device region → UAE; bad body → 400', async () => {
    const res = await sendRegion(abroad, 'US');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      assetId: 4235,
      country: 'UAE',
      applied: true,
    });
    expect(await plateOf(abroad)).toMatchObject({
      country: 'UAE',
      countryFrom: 'region',
    });
    expect((await sendRegion(abroad, 42)).status).toBe(400);
    expect((await sendRegion(abroad, 'x'.repeat(40))).status).toBe(400);
  });

  it('an account from before the rule (country unset) takes the region on its next login', async () => {
    await h.connection.collection('player-inventory').updateOne(
      { userId: oid(abroad) },
      {
        $set: { 'ownPlateNumbers.$[p].country': null },
        $unset: { 'ownPlateNumbers.$[p].countryFrom': '' },
      },
      { arrayFilters: [{ 'p.assetId': 4235 }] },
    );
    await h.redis.del(`playerInventoryData:user:mongo:${abroad.mongoId}`);
    const res = await sendRegion(abroad, 'QA');
    expect(res.body.data).toEqual({
      assetId: 4235,
      country: 'QAT',
      applied: true,
    });
  });

  it('only the default plate changes country: a bought plate keeps its own', async () => {
    await h.connection
      .collection('player-inventory')
      .updateOne({ userId: oid(saudi) }, {
        $push: {
          ownPlateNumbers: {
            assetId: 101,
            isNew: false,
            source: 'store',
            country: 'KWT',
          },
        },
      } as never);
    await h.redis.del(`playerInventoryData:user:mongo:${saudi.mongoId}`);
    const res = await request(h.server)
      .patch('/inventory/user/plate-country')
      .set(h.authHeader(saudi.accessToken))
      .send({ country: 'BHR' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ assetId: 4235, country: 'BHR' });
    const plates = (await items(saudi)).items.filter(
      (i) => i.assetType === 'number_plate_number',
    );
    expect(plates.find((p) => p.assetId === 101)?.country).toBe('KWT');
    expect(plates.find((p) => p.assetId === 4235)?.country).toBe('BHR');
    // The region never touches a bought plate either.
    await sendRegion(saudi, 'OM');
    const after = (await items(saudi)).items.find((p) => p.assetId === 101);
    expect(after?.country).toBe('KWT');
  });

  it('§22 #1 prices: band floor for NFR-002, PFR-003, PHO-002, PDC-002, PDC-003, HRN-003', async () => {
    const get = (c: string) =>
      request(h.server)
        .get(`/catalog/item/${c}`)
        .set(h.authHeader(grants.accessToken));
    for (const c of ['NFR-002', 'PFR-003', 'PHO-002', 'PDC-002', 'PDC-003']) {
      expect((await get(c)).body.data).toMatchObject({
        priceRc: 2000,
        priceRg: 150,
      });
    }
    expect((await get('HRN-003')).body.data).toMatchObject({
      priceRc: null,
      priceRg: 600,
    });
  });

  it("photo packs (Ashish 2026-11-18): catalog lists each pack's photos; owned photos carry their pack", async () => {
    const get = (c: string) =>
      request(h.server)
        .get(`/catalog/item/${c}`)
        .set(h.authHeader(grants.accessToken));
    expect((await get('PHO-001')).body.data).toMatchObject({
      name: 'Desert Pack',
      photos: [0, 1, 2, 3, 4, 5],
      photosToMake: 0,
    });
    expect((await get('PHO-003')).body.data).toMatchObject({
      name: 'Royal Pack',
      photos: [12, 13, 14, 15],
      photosToMake: 2,
    });
    expect((await get('CAR-001')).body.data.photos).toBeNull();

    // Give the account build photos 2 (Desert), 7 (Racing), 14 (Royal).
    await h.connection.collection('player-inventory').updateOne(
      { userId: oid(grants) },
      {
        $set: {
          ownAvatars: [2, 7, 14].map((assetId) => ({
            assetId,
            isNew: false,
            source: 'default',
          })),
        },
      },
    );
    await h.redis.del(`playerInventoryData:user:mongo:${grants.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${grants.mongoId}`);
    const photos = (await items(grants)).items.filter(
      (i) => i.assetType === 'photo',
    ) as (Item & { packCode?: string; packName?: string })[];
    expect(photos.map((p) => [p.assetId, p.packCode, p.packName])).toEqual([
      [2, 'PHO-001', 'Desert Pack'],
      [7, 'PHO-002', 'Racing Pack'],
      [14, 'PHO-003', 'Royal Pack'],
    ]);

    // The garage payload (owned_avatars) carries the pack too.
    const garage = await request(h.server)
      .get('/inventory/user?fields=owned_avatars')
      .set(h.authHeader(grants.accessToken));
    expect(garage.status).toBe(200);
    expect(garage.body.data.owned_avatars).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          assetId: 7,
          packCode: 'PHO-002',
          packName: 'Racing Pack',
        }),
      ]),
    );
  });

  it('Starter Stickers S07–S12 names follow the catalog (Stars … Roar)', async () => {
    const data = await items(grants);
    expect(
      ['STK-S07', 'STK-S08', 'STK-S09', 'STK-S10', 'STK-S11', 'STK-S12'].map(
        (c) => (code(data, c)[0] as Item & { name?: string })?.name,
      ),
    ).toEqual(['Stars', 'Surprise', 'Think', 'Angry', 'Sleep', 'Roar']);
  });
});
