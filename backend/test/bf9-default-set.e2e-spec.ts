/**
 * BF9 §39 default set = starter list only (Garage › Starter Loadout "Default
 * set rule"; Ashish 2026-11-23, Maulik §44) against the development Mongo and
 * Redis:
 * - a new Captain owns CHR-001, CAR-001 (+ model), NFR-S01, TTL-S01,
 *   PHO-S01 / PFR-S01 (photo / frame 901, BF35), the
 *   default plate and the CAR-001 Common kit (K1 rims 5011, K2 underglow
 *   5012, source `kit`), and none of the paid asset-0 accessories (rim 0,
 *   UGL-001, exhaust 0, engine 0, horn 0);
 * - CAR-001 shows the kit installed, every other car slot −1 (stock), and
 *   the factory kit is K1 / K2; Restore factory kit puts them back;
 * - a bought UGL-001 (asset 0) equips and shows as 0, not empty;
 * - QA "grant all": ADMIN only, refused for a normal account and with
 *   NODE_ENV=production; a player can't set `isTestAccount`; on a test
 *   account it adds the live-ops default set (source `qa`), each call one
 *   audit row.
 * Guests are `pc2_bf9-*`; inventories, car configs and the rest are removed
 * by the harness (admin_audit_log is append-only and keeps its rows).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf9-default-set --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import {
  STARTER_FRAME_ID,
  STARTER_PHOTO_ID,
} from '../src/modules/catalog/starter-identity';

type Slots = {
  rims: number;
  underglow: number;
  exhaust: number;
  trail: number;
  plateDeco: number;
  engine: number;
  horn: number;
  decals: unknown[];
};
type Car = Slots & { carSkinAssetId: number; kit: Slots };
type Loadout = { selectedCar: { carSkinAssetId: number | null }; cars: Car[] };

const K1 = 5011;
const K2 = 5012;
const PAID_ZERO = [
  'ownRims',
  'ownUnderglows',
  'ownExhaustFx',
  'ownEngineSounds',
  'ownHornSounds',
] as const;

describe('BF9 §39 default set (e2e)', () => {
  let h: E2eHarness;
  let cap: GuestSession;
  let qa: GuestSession;
  let admin: GuestSession;
  const prevEnv = process.env.NODE_ENV;
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);

  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'patch',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const inv = (s: GuestSession) =>
    h.connection.collection('player-inventory').findOne({ userId: oid(s) });
  const loadout = async (s: GuestSession) => {
    const res = await call(s, 'get', '/inventory/user/loadout');
    expect(res.status).toBe(200);
    return res.body.data as Loadout;
  };
  const car001 = (l: Loadout) => l.cars.find((c) => c.carSkinAssetId === 0)!;

  beforeAll(async () => {
    h = await createE2eHarness();
    cap = await h.auth('pc2_bf9-captain');
    qa = await h.auth('pc2_bf9-qa');
    admin = await h.auth('pc2_bf9-admin');
    await h.connection
      .collection('users')
      .updateOne({ _id: oid(admin) }, { $set: { role: 1 } });
  }, 180000);

  afterAll(async () => {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (h) await closeHarness(h);
  }, 180000);

  it('a new Captain owns the starter list + CAR-001 kit, no paid asset-0 accessory', async () => {
    const doc = (await inv(cap))!;
    const ids = (f: string) =>
      ((doc[f] ?? []) as { assetId: number }[]).map((r) => r.assetId);

    expect(ids('ownCharacters')).toEqual([0]);
    expect(ids('ownCarSkins')).toEqual([0]);
    expect(ids('ownCars')).toEqual([0]);
    expect(ids('ownNameFrames')).toEqual([10]);
    expect(ids('ownTitles')).toEqual([46]);
    expect(ids('ownRims')).toEqual([K1]);
    expect(ids('ownUnderglows')).toEqual([K2]);
    for (const f of PAID_ZERO) expect(ids(f)).not.toContain(0);
    // BF35: the starter photo PHO-S01 / frame PFR-S01 (901) are owned too
    expect(ids('ownAvatars')).toEqual([STARTER_PHOTO_ID]);
    expect(ids('ownAvatarFrames')).toEqual([STARTER_FRAME_ID]);
    for (const f of [
      'ownPlayerEmotes',
      'ownCompanions',
      'ownDecals',
      'ownExhaustFx',
      'ownEngineSounds',
      'ownHornSounds',
    ]) {
      expect(ids(f)).toEqual([]);
    }
    expect(
      (doc.ownRims as { source?: string }[]).every((r) => r.source === 'kit'),
    ).toBe(true);
    expect(await h.connection.collection('car-configs').countDocuments({ userId: oid(cap) })).toBe(1);
  });

  it('CAR-001 shows the kit installed, other slots −1, factory kit K1 / K2', async () => {
    const c = car001(await loadout(cap));
    expect(c).toMatchObject({
      rims: K1,
      underglow: K2,
      exhaust: -1,
      trail: -1,
      engine: -1,
      horn: -1,
      decals: [],
    });
    expect(c.kit).toMatchObject({ rims: K1, underglow: K2, exhaust: -1 });
  });

  it('a bought UGL-001 (asset 0) equips and shows 0; Restore factory kit puts K2 back', async () => {
    // Not owned: an older build empties a per-car slot with 0, so an unowned
    // 0 empties the slot (BF9 round 1, garage-equip.service) — never equips it.
    let res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'underglow',
      assetId: 0,
      carSkinAssetId: 0,
    });
    expect(res.status).toBe(200);
    expect(car001(await loadout(cap)).underglow).toBe(-1);

    // Simulated Store purchase of UGL-001 (M17 lands it like this).
    await h.connection.collection('player-inventory').updateOne(
      { userId: oid(cap) },
      {
        $push: {
          ownUnderglows: { assetId: 0, isNew: true, source: 'store', acquiredAt: new Date() },
        },
      } as never,
    );
    await h.redis.del(`playerInventoryData:user:mongo:${cap.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${cap.mongoId}`);

    res = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'underglow',
      assetId: 0,
      carSkinAssetId: 0,
    });
    expect(res.status).toBe(200);
    expect(car001(await loadout(cap)).underglow).toBe(0);

    res = await call(cap, 'post', '/inventory/user/restore-kit', { carSkinAssetId: 0 });
    expect(res.status).toBe(200);
    const c = car001(await loadout(cap));
    expect([c.rims, c.underglow]).toEqual([K1, K2]);
  });

  it('QA grant all: ADMIN only, never a normal account, never on production; the player cannot set the flag', async () => {
    const url = (s: GuestSession, tail = '') => `/admin/qa/test-accounts/${s.mongoId}${tail}`;

    // Not staff.
    let res = await call(qa, 'post', url(qa), { on: true });
    expect(res.status).toBe(403);
    res = await call(qa, 'post', url(qa, '/grant-all'), {});
    expect(res.status).toBe(403);

    // The player can't send the flag (whitelisted DTO).
    res = await call(qa, 'patch', '/user/update', { isTestAccount: true });
    expect(res.status).toBe(400);
    expect((await h.connection.collection('users').findOne({ _id: oid(qa) }))?.isTestAccount).not.toBe(true);

    // Staff, normal account → refused.
    res = await call(admin, 'post', url(qa, '/grant-all'), {});
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('NOT_TEST_ACCOUNT');

    // Production → "grant all" refused (fail closed), nothing written. The
    // flag itself works on production since M26d (Maulik §87.1).
    process.env.NODE_ENV = 'production';
    try {
      res = await call(admin, 'post', url(qa, '/grant-all'), { reason: 'bf9 e2e' });
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).toContain('QA_NOT_ALLOWED');
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
    expect((await h.connection.collection('users').findOne({ _id: oid(qa) }))?.isTestAccount).not.toBe(true);
  });

  it('QA grant all on a test account adds the live-ops default set (source qa), audited', async () => {
    process.env.NODE_ENV = 'test';
    const url = (tail = '') => `/admin/qa/test-accounts/${qa.mongoId}${tail}`;

    let res = await call(admin, 'post', url(), { on: true, reason: 'bf9 e2e' });
    expect(res.status).toBe(200);
    expect(res.body.data ?? res.body).toMatchObject({ isTestAccount: true });

    const before = (await inv(qa))!;
    res = await call(admin, 'post', url('/grant-all'), { reason: 'bf9 e2e' });
    expect(res.status).toBe(200);
    const after = (await inv(qa))!;
    const count = (d: Record<string, unknown>) =>
      Object.keys(d)
        .filter((k) => k.startsWith('own') && Array.isArray(d[k]))
        .reduce((n, k) => n + (d[k] as unknown[]).length, 0);
    expect(count(after)).toBeGreaterThan(count(before));
    const qaRows = Object.keys(after)
      .filter((k) => k.startsWith('own') && Array.isArray(after[k]))
      .flatMap((k) => after[k] as { source?: string }[])
      .filter((r) => r.source === 'qa');
    expect(qaRows.length).toBeGreaterThan(0);
    // Starter rows are untouched.
    expect((after.ownNameFrames as { assetId: number; source?: string }[]).find((r) => r.assetId === 10)?.source).toBe('starter');

    const audits = await h.connection
      .collection('admin_audit_log')
      .find({ target: { $in: [`user:${qa.mongoId}:isTestAccount`, `inventory:${qa.mongoId}:qa-grant-all`] } })
      .toArray();
    // One row per call from the interceptor + the service's before/after row.
    expect(audits.some((a) => a.target === `inventory:${qa.mongoId}:qa-grant-all`)).toBe(true);
    expect(audits.some((a) => a.target === `user:${qa.mongoId}:isTestAccount`)).toBe(true);
  });
});
