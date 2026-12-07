/**
 * M16 · Garage and loadout (INV-01…04, INV-07; GDD 2026-11-16) against the
 * development Mongo:
 * - equip is instant on the current car → the server loadout changes → a
 *   re-login keeps it; the selected car is server state;
 * - 'Equip on all cars' (no dialog) on every owned car; Decals and the Plate
 *   refuse it;
 * - one plate on one car (the old car reverts to the default 4235); a bought
 *   plate's country is fixed, only the default plate changes country;
 * - 5 sticker slots in order (add / remove / reorder), a 6th refused;
 * - decals: 4 zones, x / y 0–1, scale 0.5×–1.5×, per car only;
 * - VIP-only items refused without VIP, a lapsed VIP item reverts;
 * - Restore factory kit; no buying (unowned items refused);
 * - My names: free switch once every 7 days, no card used.
 * Guests (and their name history rows) are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m16-garage
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RewardGrantService } from '../src/modules/reward-grant/reward-grant.service';
import { levelUpKey } from '../src/modules/reward-grant/level-reward.service';
import { RewardGrantKind } from '../src/modules/reward-grant/schemas/reward-grant.schema';
import { catalogItem } from '../src/modules/catalog/catalog.data';
import { PlayerInventoryService } from '../src/modules/player-inventory/player-inventory.service';
import { CarConfigService } from '../src/modules/car-config/car-config.service';

type Slots = {
  rims: number;
  underglow: number;
  exhaust: number;
  trail: number;
  plateDeco: number;
  engine: number;
  horn: number;
  decals: {
    zone: string;
    decalAssetId: number;
    x: number;
    y: number;
    scale: number;
    flipped: boolean;
  }[];
};
type Car = Slots & {
  carSkinAssetId: number;
  carModelAssetId: number | null;
  itemCode: string | null;
  plate: {
    assetId: number;
    isDefault: boolean;
    display: string;
    country: string | null;
    tier: string | null;
  };
  kit: Slots;
};
type Loadout = {
  selectedCar: { carSkinAssetId: number | null };
  identity: Record<string, number | null>;
  cars: Car[];
  stickers: { owned: string[]; equipped: (string | null)[] };
  vipActive: boolean;
};

const id = (code: string) => catalogItem(code)!.assetId!;
const BOUGHT_PLATE = 990016;

describe('M16 garage + loadout (e2e)', () => {
  let h: E2eHarness;
  let cap: GuestSession;
  let namer: GuestSession;
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);

  const call = (
    s: GuestSession,
    method: 'get' | 'patch' | 'put' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const loadout = async (s: GuestSession) => {
    const res = await call(s, 'get', '/inventory/user/loadout');
    expect(res.status).toBe(200);
    return res.body.data as Loadout;
  };
  const car = (l: Loadout, skin: number) =>
    l.cars.find((c) => c.carSkinAssetId === skin)!;
  const grant = (s: GuestSession, code: string, n: number) =>
    h.app.get(RewardGrantService).grant({
      userId: s.mongoId,
      kind: RewardGrantKind.LEVEL_UP,
      grantKey: levelUpKey(s.mongoId, 100 + n),
      item: { itemCode: code },
    });
  /** Raw inventory write (simulated store / M19 state), then cache refresh. */
  const writeInv = async (s: GuestSession, update: object) => {
    await h.connection
      .collection('player-inventory')
      .updateOne({ userId: oid(s) }, update);
    await h.redis.del(`playerInventoryData:user:mongo:${s.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${s.mongoId}`);
  };

  beforeAll(async () => {
    h = await createE2eHarness();
    cap = await h.auth('m16-captain');
    namer = await h.auth('m16-names');
    // Owned set for the tests (store / rewards land like this).
    const codes = [
      'CAR-002',
      'RIM-002',
      'RIM-003',
      'UGL-003',
      'DEC-002',
      'PDC-002',
      'NFR-002',
    ];
    for (const [i, code] of codes.entries()) await grant(cap, code, i);
    // A bought plate (M20 plate shop): fixed country KSA.
    await writeInv(cap, {
      $push: {
        ownPlateNumbers: {
          assetId: BOUGHT_PLATE,
          isNew: false,
          source: 'store',
          acquiredAt: new Date(),
          country: 'KSA',
        },
      },
    });
  }, 240000);

  afterAll(async () => {
    await h.connection
      .collection('user_name_history')
      .deleteMany({ userId: { $in: [oid(cap), oid(namer)] } });
    await closeHarness(h);
  }, 180000);

  it('new Captain: selected car, starter identity, 5 stickers, default plate', async () => {
    const l = await loadout(cap);
    const first = id('CAR-001');
    expect(l.selectedCar.carSkinAssetId).toBe(first);
    expect(l.identity.nameFrame).toBe(id('NFR-S01'));
    expect(l.identity.title).toBe(id('TTL-S01'));
    expect(l.stickers.equipped).toEqual([
      'STK-S01',
      'STK-S02',
      'STK-S03',
      'STK-S04',
      'STK-S05',
    ]);
    // Every owned car (dev accounts own the alpha set) incl. the granted one.
    const skins = l.cars.map((c) => c.carSkinAssetId);
    expect(skins).toEqual(expect.arrayContaining([first, id('CAR-002')]));
    expect(new Set(skins).size).toBe(skins.length);
    expect(car(l, first).plate).toEqual(
      expect.objectContaining({ assetId: 4235, isDefault: true }),
    );
    expect(l.vipActive).toBe(false);
  });

  it('equip is instant on the current car, and a re-login keeps it', async () => {
    const res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'rims',
      assetId: id('RIM-003'),
    });
    expect(res.status).toBe(200);
    const first = id('CAR-001');
    expect(car(res.body.data, first).rims).toBe(id('RIM-003'));
    // The other car keeps its own rims (per car).
    expect(car(res.body.data, id('CAR-002')).rims).not.toBe(id('RIM-003'));

    cap = await h.auth('m16-captain');
    expect(car(await loadout(cap), first).rims).toBe(id('RIM-003'));
  });

  it('identity equips are global; the selected car is server state', async () => {
    let res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'nameFrame',
      assetId: id('NFR-002'),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.identity.nameFrame).toBe(id('NFR-002'));

    res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'car',
      assetId: id('CAR-002'),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.selectedCar.carSkinAssetId).toBe(id('CAR-002'));
    const items = await call(cap, 'get', '/inventory/user/items');
    expect(items.body.data.selectedCar.carSkinAssetId).toBe(id('CAR-002'));

    // Required identity slots never go empty.
    res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'title',
      assetId: null,
    });
    expect(res.status).toBe(400);
    expect(res.body.code ?? res.body.message?.code).toBeDefined();
  });

  it('no buying in the Garage: an unowned item is refused', async () => {
    const res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'rims',
      assetId: 987654,
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('GARAGE_NOT_OWNED');
  });

  it("'Equip on all cars' fits every owned car in one call; Decals and Plate refuse it", async () => {
    const res = await call(cap, 'patch', '/inventory/user/equip-all-cars', {
      slot: 'underglow',
      assetId: id('UGL-003'),
    });
    expect(res.status).toBe(200);
    expect(res.body.cars).toBe((res.body.data as Loadout).cars.length);
    expect(res.body.cars).toBeGreaterThanOrEqual(2);
    for (const c of (res.body.data as Loadout).cars) {
      expect(c.underglow).toBe(id('UGL-003'));
    }
    for (const slot of ['decal', 'plate']) {
      const no = await call(cap, 'patch', '/inventory/user/equip-all-cars', {
        slot,
        assetId: slot === 'plate' ? BOUGHT_PLATE : id('DEC-002'),
      });
      expect(no.status).toBe(400);
      expect(JSON.stringify(no.body)).toContain('EQUIP_ALL_NOT_ALLOWED');
    }
  });

  it('one plate on one car: moving it reverts the old car to the default 4235', async () => {
    const a = id('CAR-001');
    const b = id('CAR-002');
    let res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'plate',
      assetId: BOUGHT_PLATE,
      carSkinAssetId: a,
    });
    expect(res.status).toBe(200);
    expect(car(res.body.data, a).plate).toEqual(
      expect.objectContaining({
        assetId: BOUGHT_PLATE,
        isDefault: false,
        country: 'KSA',
      }),
    );
    res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'plate',
      assetId: BOUGHT_PLATE,
      carSkinAssetId: b,
    });
    expect(car(res.body.data, b).plate.assetId).toBe(BOUGHT_PLATE);
    expect(car(res.body.data, a).plate).toEqual(
      expect.objectContaining({ assetId: 4235, isDefault: true }),
    );
  });

  it('plate country: fixed on a bought plate, only the default 4235 changes', async () => {
    const res = await call(cap, 'patch', '/inventory/user/plate-country', {
      country: 'UAE',
    });
    expect(res.status).toBe(200);
    const l = await loadout(cap);
    expect(car(l, id('CAR-001')).plate).toEqual(
      expect.objectContaining({ assetId: 4235, country: 'UAE' }),
    );
    expect(car(l, id('CAR-002')).plate.country).toBe('KSA');
  });

  it('plate tag (Number Plate #29): worked out by the server from plate_tiers, the same on both reads', async () => {
    const l = await loadout(cap);
    const res = await call(cap, 'get', '/inventory/user/items');
    expect(res.status).toBe(200);
    const plates = (
      res.body.data.items as {
        assetType: string;
        assetId: number;
        tier?: string | null;
      }[]
    ).filter((i) => i.assetType === 'number_plate_number');
    expect(plates.find((p) => p.assetId === 4235)?.tier).toBe('Default');
    expect(car(l, id('CAR-001')).plate.tier).toBe('Default');
    const bought = plates.find((p) => p.assetId === BOUGHT_PLATE);
    const shown = car(l, id('CAR-002')).plate;
    expect(shown.assetId).toBe(BOUGHT_PLATE);
    expect(shown.tier).toBe(bought?.tier);
    expect([
      'Crown',
      'Edition',
      'Prestige',
      'Heritage',
      'Short',
      'Pattern',
      'Classic',
      'Standard',
    ]).toContain(shown.tier);
  });

  it('stickers: 5 slots in order, reorder / remove, a 6th refused', async () => {
    let res = await call(cap, 'put', '/inventory/user/stickers', {
      slots: ['STK-S07', 'STK-S01', 'STK-S03'],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.equipped).toEqual([
      'STK-S07',
      'STK-S01',
      'STK-S03',
      null,
      null,
    ]);
    res = await call(cap, 'put', '/inventory/user/stickers', {
      slots: ['STK-S01', 'STK-S02', 'STK-S03', 'STK-S04', 'STK-S05', 'STK-S06'],
    });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('STICKER_SLOTS_FULL');
    res = await call(cap, 'put', '/inventory/user/stickers', {
      slots: ['STK-S01', 'STK-S01'],
    });
    expect(res.status).toBe(400);
    res = await call(cap, 'put', '/inventory/user/stickers', {
      slots: ['STK-999'],
    });
    expect(res.status).toBe(400);
    // The in-match panel reads the same slots.
    const panel = await call(cap, 'get', '/inventory/user/stickers');
    expect(panel.body.data.equipped.slice(0, 3)).toEqual([
      'STK-S07',
      'STK-S01',
      'STK-S03',
    ]);
  });

  it('decals: a zone per car, position 0–1 and scale 0.5×–1.5×', async () => {
    const b = id('CAR-002');
    let res = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'sideL',
      decalAssetId: id('DEC-002'),
      x: 0.2,
      y: 0.75,
      scale: 1.4,
    });
    expect(res.status).toBe(200);
    expect(car(res.body.data, b).decals).toEqual([
      expect.objectContaining({
        zone: 'sideL',
        decalAssetId: id('DEC-002'),
        x: 0.2,
        y: 0.75,
        scale: 1.4,
      }),
    ]);
    expect(car(res.body.data, b).decals[0].flipped).toBe(false);

    // Flip (Decal System #16): mirrored in place, saved per zone; the read-back
    // keeps it; flipping again undoes it; position and scale don't move.
    res = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'sideL',
      decalAssetId: id('DEC-002'),
      x: 0.2,
      y: 0.75,
      scale: 1.4,
      flipped: true,
    });
    expect(res.status).toBe(200);
    expect(car(res.body.data, b).decals[0]).toMatchObject({
      flipped: true,
      x: 0.2,
      y: 0.75,
      scale: 1.4,
    });
    const reread = await call(cap, 'get', '/inventory/user/loadout');
    expect(car(reread.body.data, b).decals[0].flipped).toBe(true);
    res = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'sideL',
      decalAssetId: id('DEC-002'),
      x: 0.2,
      y: 0.75,
      scale: 1.4,
      flipped: false,
    });
    expect(car(res.body.data, b).decals[0].flipped).toBe(false);
    const notBool = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'sideL',
      decalAssetId: id('DEC-002'),
      flipped: 'yes',
    });
    expect(notBool.status).toBe(400);

    // Same design in another zone is fine; the other car is untouched.
    res = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'back',
      decalAssetId: id('DEC-002'),
    });
    expect(car(res.body.data, b).decals).toHaveLength(2);
    expect(car(res.body.data, id('CAR-001')).decals).toHaveLength(0);

    const big = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'front',
      decalAssetId: id('DEC-002'),
      scale: 1.6,
    });
    expect(big.status).toBe(400);
    const top = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'top',
      decalAssetId: id('DEC-002'),
    });
    expect(top.status).toBe(400);

    res = await call(cap, 'put', '/inventory/user/decal', {
      carSkinAssetId: b,
      zone: 'back',
      decalAssetId: null,
    });
    expect(car(res.body.data, b).decals.map((d) => d.zone)).toEqual(['sideL']);
  });

  it('VIP: refused while not a member; a lapsed VIP item reverts', async () => {
    const vipFrame = id('NFR-023');
    await writeInv(cap, {
      $push: {
        ownNameFrames: { assetId: vipFrame, isNew: false, source: 'vip' },
      },
    });
    const res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'nameFrame',
      assetId: vipFrame,
    });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('VIP_REQUIRED');
    const legacy = await call(cap, 'patch', '/inventory/user/update', {
      equipped_nameFrame: vipFrame,
    });
    expect(legacy.status).toBe(403);

    // Equipped during a membership, then it lapsed (M19 sets the flag).
    await writeInv(cap, {
      $set: { eqpNameFrame: vipFrame, 'vipRevert.nameFrame': id('NFR-002') },
    });
    const l = await loadout(cap);
    expect(l.identity.nameFrame).toBe(id('NFR-002'));
  });

  it('Restore factory kit returns the kit slots (the plate stays)', async () => {
    const b = id('CAR-002');
    const before = car(await loadout(cap), b);
    const res = await call(cap, 'post', '/inventory/user/restore-kit', {
      carSkinAssetId: b,
    });
    expect(res.status).toBe(200);
    const after = car(res.body.data, b);
    const inv = await h.app
      .get(PlayerInventoryService)
      .findByUserIdMongoDoc(cap.mongoId);
    const owns = (list: { assetId: number }[] | undefined, v: number) =>
      (list ?? []).some((a) => a.assetId === v);
    // an empty slot reads -1 (BF9: asset id 0 is a real item)
    expect(after.rims).toBe(
      owns(inv.ownRims, before.kit.rims) ? before.kit.rims : -1,
    );
    expect(after.underglow).toBe(
      owns(inv.ownUnderglows, before.kit.underglow) ? before.kit.underglow : -1,
    );
    expect(after.plate.assetId).toBe(BOUGHT_PLATE);
    // Car configs are still one per car.
    const configs = await h.app.get(CarConfigService).findByUserId(cap.mongoId);
    expect(configs.data.filter((c) => c.skinAssetId === b)).toHaveLength(1);
  });

  it('My names: a card adds a name; a saved name switches back free, once every 7 days', async () => {
    let names = await call(namer, 'get', '/profile/names');
    expect(names.status).toBe(200);
    const generated = names.body.data.active as string;
    const cards = names.body.data.rename_cards as number;
    expect(names.body.data.saved).toEqual([]);

    const fresh = `M16n${Date.now().toString(36).slice(-8)}`;
    const ren = await call(namer, 'post', '/profile/rename', {
      username: fresh,
    });
    expect(ren.status).toBe(200);
    names = await call(namer, 'get', '/profile/names');
    expect(names.body.data.active).toBe(fresh);
    expect(names.body.data.saved).toEqual([generated]);
    expect(names.body.data.rename_cards).toBe(cards - 1);

    const sw = await call(namer, 'post', '/profile/names/switch', {
      username: generated,
    });
    expect(sw.status).toBe(200);
    expect(sw.body.data.my_names.active).toBe(generated);
    expect(sw.body.data.my_names.saved).toEqual([fresh]);
    expect(sw.body.data.my_names.rename_cards).toBe(cards - 1);
    expect(sw.body.data.my_names.canSwitch).toBe(false);

    const again = await call(namer, 'post', '/profile/names/switch', {
      username: fresh,
    });
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.body)).toContain('NAME_SWITCH_COOLDOWN');

    const notSaved = await call(namer, 'post', '/profile/names/switch', {
      username: 'NotMine123',
    });
    expect(notSaved.status).toBe(400);
  });
});
