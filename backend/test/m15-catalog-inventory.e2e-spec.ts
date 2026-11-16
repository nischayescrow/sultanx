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
 * - no route credits RC from a purchase (ledger policy; no purchase route);
 * - the default plate is the only plate whose country changes.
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
        country: null,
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

    // No purchase / IAP route exists yet (M17 / M18 add them with their own e2e).
    const routes = String(
      (
        h.app.getHttpAdapter().getInstance() as { printRoutes: () => string }
      ).printRoutes(),
    );
    expect(routes).not.toMatch(/purchase|\bbuy\b|iap/i);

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
  });
});
