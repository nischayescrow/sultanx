import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { applyCatalogOverlay } from '../catalog/catalog-overlay';
import { catalogItem, catalogItemByRef } from '../catalog/catalog.data';
import { CatalogPriceChangeStatus } from '../catalog/schemas/catalog-item-row.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { STORE_DEFAULTS, storeSchema } from '../config/keys/store.schema';
import { priceVersions } from '../store/front/price-version';
import { STORE_ITEMS, storeItem } from '../store/front/store-items';
import { UserRole } from '../user/schemas/user.schema';
import { CatalogAdminService } from './catalog-admin.service';
import type { EditBody } from './dto/catalog-admin.schemas';

/**
 * M26c · ADM-15 / 15b / 15c service on an in-memory `catalog_items` /
 * `catalog_price_changes` and the real live catalog (overlay).
 */
type Row = {
  _id: Types.ObjectId;
  code: string;
  created: boolean;
  fields: Record<string, unknown>;
  lifecycle: string | null;
  releaseAt: Date | null;
  rev: number;
};
type Change = Record<string, any> & {
  _id: Types.ObjectId;
  code: string;
  status: CatalogPriceChangeStatus;
};

class MemoryRepo {
  rows = new Map<string, Row>();
  changes: Change[] = [];

  async allRows() {
    return [...this.rows.values()].map((r) => structuredClone(r));
  }
  async row(code: string) {
    const r = this.rows.get(code);
    return r ? structuredClone(r) : null;
  }
  async writeRow(code: string, rev: number, set: Partial<Row>) {
    const r = this.rows.get(code);
    if ((r?.rev ?? 0) !== rev) {
      throw new ConflictException({ code: 'CATALOG_STALE' });
    }
    const next: Row = {
      _id: r?._id ?? new Types.ObjectId(),
      code,
      created: false,
      fields: {},
      lifecycle: null,
      releaseAt: null,
      ...r,
      ...set,
      rev: rev + 1,
    } as Row;
    this.rows.set(code, next);
    return structuredClone(next);
  }
  async insertCreated(
    code: string,
    fields: Record<string, unknown>,
    lifecycle: string,
    releaseAt: Date | null,
  ) {
    if (this.rows.has(code)) {
      throw new ConflictException({ code: 'CATALOG_ID_TAKEN' });
    }
    const row: Row = {
      _id: new Types.ObjectId(),
      code,
      created: true,
      fields,
      lifecycle,
      releaseAt,
      rev: 1,
    };
    this.rows.set(code, row);
    return structuredClone(row);
  }
  async createChange(c: Record<string, any>) {
    const row: Change = {
      ...c,
      _id: new Types.ObjectId(),
      status: CatalogPriceChangeStatus.WAITING,
      createdAt: new Date(),
    } as Change;
    this.changes.unshift(row);
    return { ...row };
  }
  async change(id: string) {
    return this.changes.find((c) => String(c._id) === id) ?? null;
  }
  async listChanges(f: { status?: string[]; code?: string }) {
    const rows = this.changes.filter(
      (c) =>
        (!f.status?.length || f.status.includes(c.status)) &&
        (!f.code || c.code === f.code),
    );
    return { rows, total: rows.length };
  }
  async openChanges() {
    return this.changes.filter((c) =>
      [
        CatalogPriceChangeStatus.WAITING,
        CatalogPriceChangeStatus.APPROVED,
      ].includes(c.status),
    );
  }
  async supersedeOpen(code: string, except: Types.ObjectId) {
    let n = 0;
    for (const c of this.changes) {
      if (
        c.code === code &&
        !c._id.equals(except) &&
        [
          CatalogPriceChangeStatus.WAITING,
          CatalogPriceChangeStatus.APPROVED,
        ].includes(c.status)
      ) {
        c.status = CatalogPriceChangeStatus.SUPERSEDED;
        n += 1;
      }
    }
    return n;
  }
  async transition(
    id: Types.ObjectId,
    from: string,
    set: Record<string, unknown>,
  ) {
    const c = this.changes.find((x) => x._id.equals(id));
    if (!c || c.status !== from) return null;
    Object.assign(c, set);
    return { ...c };
  }
  async dueApproved(now: Date) {
    return this.changes.filter(
      (c) =>
        c.status === CatalogPriceChangeStatus.APPROVED &&
        c.effectiveAt &&
        c.effectiveAt.getTime() <= now.getTime(),
    );
  }
}

const LIVE_OPS = {
  actorId: new Types.ObjectId().toHexString(),
  role: UserRole.LIVE_OPS,
};
const BILKESH = {
  actorId: new Types.ObjectId().toHexString(),
  role: UserRole.LEAD,
};

describe('M26c CatalogAdminService (ADM-15 / 15b / 15c)', () => {
  let repo: MemoryRepo;
  let now: Date;
  let deals: Map<string, { id: string; endsAt: Date }>;
  let assets: { syncCatalogMirror: jest.Mock; refHolder: jest.Mock };
  let audit: { record: jest.Mock };
  let svc: CatalogAdminService;
  let storeCfg: typeof STORE_DEFAULTS;

  const reapply = () =>
    applyCatalogOverlay(
      [...repo.rows.values()].map((r) => ({
        code: r.code,
        created: r.created,
        fields: r.fields as never,
        lifecycle: r.lifecycle as never,
        releaseAt: r.releaseAt,
      })),
    );

  beforeEach(() => {
    applyCatalogOverlay([]);
    repo = new MemoryRepo();
    now = new Date('2027-03-01T12:00:00Z');
    deals = new Map();
    assets = {
      syncCatalogMirror: jest.fn().mockResolvedValue('updated'),
      refHolder: jest.fn().mockResolvedValue({ exists: false, itemCode: null }),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    storeCfg = STORE_DEFAULTS;
    svc = new CatalogAdminService(
      repo as never,
      { changed: jest.fn(async () => reapply()) } as never,
      assets as never,
      audit as never,
      { get: jest.fn(async () => storeCfg) } as never,
      { now: () => now } as never,
      {
        context: jest.fn(async () => ({
          now,
          deals: new Map(
            [...deals].map(([c, d]) => [
              c,
              { ...d, instrument: 'daily', pct: 25, startsAt: now },
            ]),
          ),
        })),
      } as never,
    );
  });

  afterAll(() => applyCatalogOverlay([]));

  const edit = (code: string, body: Omit<EditBody, 'rev'>, actor = LIVE_OPS) =>
    repo
      .row(code)
      .then((r) => svc.edit(code, { rev: r?.rev ?? 0, ...body }, actor));

  const code = <T>(p: Promise<T>) =>
    p.then(
      () => 'ok',
      (e: { getResponse?: () => { code?: string } }) =>
        e.getResponse?.().code ?? String(e),
    );

  it('the list shows every item with its tab, lifecycle and note', async () => {
    const res = await svc.list({ tab: 'All', page: 1, limit: 1000 });
    const rows = new Map(res.data.map((r) => [r.code, r]));
    expect(rows.get('RIM-003')).toMatchObject({
      tab: 'Car accessories',
      lifecycle: 'live',
      scope: 'all',
    });
    expect(rows.get('CHR-001')).toMatchObject({
      tab: 'Identity',
      note: 'Starter',
      scope: 'none',
    });
    expect(rows.get('STK-S01')).toMatchObject({
      note: 'Owned by every Captain',
    });
    expect(rows.get('CAR-026')).toMatchObject({ note: 'Limited' });
    expect(res.tabs.find((t) => t.tab === 'Cars')!.count).toBeGreaterThan(29);
    const cars = await svc.list({
      tab: 'Cars',
      page: 1,
      limit: 1000,
      q: 'stallion',
    });
    expect(cars.data.every((r) => r.tab === 'Cars')).toBe(true);
  });

  it('name / art / release publish at once and are logged; the mirror row follows', async () => {
    const res = await edit('DEC-006', {
      name: 'Islamic Star',
      art: 'dec_islamic_star',
    });
    expect(res.priceChange).toBeNull();
    expect(catalogItem('DEC-006')).toMatchObject({
      name: 'Islamic Star',
      art: 'dec_islamic_star',
    });
    expect(repo.rows.get('DEC-006')!.fields).toEqual({
      name: 'Islamic Star',
      art: 'dec_islamic_star',
    });
    expect(assets.syncCatalogMirror).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'DEC-006' }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'catalog:DEC-006' }),
    );
  });

  it('a live price change waits for Bilkesh; nothing changes until sign-off', async () => {
    const versions = priceVersions(storeItem('RIM-003')!, null);
    expect(await code(edit('RIM-003', { priceRc: 2200, priceRg: 220 }))).toBe(
      'CATALOG_REASON_REQUIRED',
    );
    const res = await edit('RIM-003', {
      priceRc: 2200,
      priceRg: 220,
      reason: 'rim price test',
    });
    expect(res.priceChange).toMatchObject({
      status: 'waiting',
      from: { priceRc: 2500, priceRg: 250, rarity: 'rare' },
      to: { priceRc: 2200, priceRg: 220, rarity: 'rare' },
      band: 'rare · inside',
    });
    expect([
      catalogItem('RIM-003')!.priceRc,
      catalogItem('RIM-003')!.priceRg,
    ]).toEqual([2500, 250]);
    expect(priceVersions(storeItem('RIM-003')!, null)).toEqual(versions);
    expect(repo.rows.has('RIM-003')).toBe(false);
  });

  it('a price outside the rarity band is refused, nothing written', async () => {
    expect(
      await code(
        edit('RIM-003', { priceRc: 2200, priceRg: 1100, reason: 'too much' }),
      ),
    ).toBe('CATALOG_INVALID');
    expect(
      await code(edit('RIM-003', { priceRg: null, reason: 'RC only' })),
    ).toBe('CATALOG_INVALID');
    expect(repo.changes).toHaveLength(0);
    expect(repo.rows.size).toBe(0);
  });

  it('sign-off: never the requester, never Live Ops; Bilkesh applies it and the price version moves (STO-11b)', async () => {
    const before = priceVersions(storeItem('RIM-003')!, null);
    const { priceChange } = await edit('RIM-003', {
      priceRc: 2200,
      priceRg: 220,
      reason: 'rim price test',
    });
    const id = priceChange!.id;
    await expect(svc.approve(id, LIVE_OPS)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    // BF61 (Lobby Config #11): ADMIN no longer signs off prices.
    const admin = { actorId: '64b0000000000000000000a1', role: UserRole.ADMIN };
    expect(await code(svc.approve(id, admin))).toBe('CATALOG_NOT_APPROVER');
    expect(await code(svc.reject(id, admin, 'no'))).toBe(
      'CATALOG_NOT_APPROVER',
    );
    const sameLead = { actorId: LIVE_OPS.actorId, role: UserRole.LEAD };
    expect(await code(svc.approve(id, sameLead))).toBe('CATALOG_SAME_PERSON');

    const res = await svc.approve(id, BILKESH, 'ok');
    expect(res.data.status).toBe('applied');
    expect([
      catalogItem('RIM-003')!.priceRc,
      catalogItem('RIM-003')!.priceRg,
    ]).toEqual([2200, 220]);
    expect(storeItem('RIM-003')!.priceRg).toBe(220);
    const after = priceVersions(storeItem('RIM-003')!, null);
    expect(after.priceVersionRc).not.toBe(before.priceVersionRc);
    expect(after.priceVersionRg).not.toBe(before.priceVersionRg);
    expect(repo.rows.get('RIM-003')!.fields).toEqual({
      priceRc: 2200,
      priceRg: 220,
    });
    expect(assets.syncCatalogMirror).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'RIM-003', priceRc: 2200 }),
    );
    expect(await code(svc.approve(id, BILKESH))).toBe('CATALOG_NOT_WAITING');
  });

  it('a live deal on the item: approved now, applied when the deal ends', async () => {
    const { priceChange } = await edit('RIM-003', {
      priceRc: 2200,
      priceRg: 220,
      reason: 'after the deal',
    });
    const end = new Date(now.getTime() + 3 * 3600_000);
    deals.set('RIM-003', { id: 'DSC-001:2027-03-01', endsAt: end });
    const res = await svc.approve(priceChange!.id, BILKESH);
    expect(res.data).toMatchObject({
      status: 'approved',
      waitDealId: 'DSC-001:2027-03-01',
    });
    expect(new Date(res.data.effectiveAt!).getTime()).toBe(end.getTime());
    expect(catalogItem('RIM-003')!.priceRg).toBe(250);

    expect(await svc.applyDue()).toBe(0);
    now = new Date(end.getTime() + 60_000);
    deals.clear();
    expect(await svc.applyDue()).toBe(1);
    expect(catalogItem('RIM-003')!.priceRg).toBe(220);
    expect(repo.changes[0].status).toBe('applied');
  });

  it('reject keeps the price; a newer request supersedes the older one', async () => {
    const first = (
      await edit('RIM-003', { priceRc: 2200, priceRg: 220, reason: 'first' })
    ).priceChange!;
    const second = (
      await edit('RIM-003', { priceRc: 2300, priceRg: 230, reason: 'second' })
    ).priceChange!;
    expect((await repo.change(first.id))!.status).toBe('superseded');
    expect(await code(svc.reject(second.id, LIVE_OPS, 'no'))).not.toBe('ok');
    const res = await svc.reject(second.id, BILKESH, 'keep the GDD price');
    expect(res.data.status).toBe('rejected');
    expect(catalogItem('RIM-003')!.priceRc).toBe(2500);
  });

  it('owned items are never repriced or taken back: archive keeps the item for its owners', async () => {
    // The service has no inventory / wallet dependency at all.
    expect(CatalogAdminService.length).toBe(7);
    await edit('DEC-006', { lifecycle: 'archived' });
    expect(STORE_ITEMS.some((i) => i.code === 'DEC-006')).toBe(false);
    expect(catalogItemByRef(AssetType.DECAL, 5)?.code).toBe('DEC-006');
    expect(repo.rows.get('DEC-006')!.lifecycle).toBe('archived');
    expect(await code(edit('DEC-006', { lifecycle: 'draft' }))).toBe(
      'CATALOG_INVALID',
    );
  });

  describe('BF33 · Archived → Live only through a Re-Drop (Store Design #13)', () => {
    // RD-2027-03 opens Thu 18 Mar 2027 8 PM GST (3rd Thursday).
    const RD = {
      id: 'RD-2027-03',
      name: 'March Re-Drop',
      at: '2027-03-18T16:00:00.000Z',
      items: ['DEC-006', 'RIM-003', 'UGL-005'],
    };

    it('direct relist refused with CATALOG_REDROP_ONLY and a clear message; the item stays Archived', async () => {
      await edit('DEC-006', { lifecycle: 'archived' });
      const err = await edit('DEC-006', { lifecycle: 'live' }).then(
        () => null,
        (e: { getResponse: () => { code: string; message: string } }) =>
          e.getResponse(),
      );
      expect(err?.code).toBe('CATALOG_REDROP_ONLY');
      expect(err?.message).toMatch(/only through a Re-Drop/);
      expect(repo.rows.get('DEC-006')!.lifecycle).toBe('archived');
      expect(storeItem('DEC-006')).toBeUndefined();
      // ADM-15b reads why Live is off.
      const d = await svc.detail('DEC-006');
      expect(d.relist).toEqual({ allowed: false, redrop: null });
      // The editor's live check reports it too.
      const chk = await svc.check({
        mode: 'edit',
        code: 'DEC-006',
        lifecycle: 'live',
      } as never);
      expect(chk.data.issues[0]).toMatch(/only through a Re-Drop/);
    });

    it('store.redrops may list an item Archived in ADM-15 (the only way back); never-sold items stay refused', async () => {
      await edit('DEC-006', { lifecycle: 'archived' });
      const parse = (items: string[]) =>
        storeSchema.safeParse({
          ...STORE_DEFAULTS,
          redrops: [{ ...RD, items }],
        }).success;
      expect(parse(['DEC-006', 'RIM-003', 'UGL-005'])).toBe(true);
      expect(parse(['CAR-M01', 'RIM-003', 'UGL-005'])).toBe(false);
    });

    it('listed in a Re-Drop that has not opened yet: still refused', async () => {
      await edit('DEC-006', { lifecycle: 'archived' });
      storeCfg = { ...STORE_DEFAULTS, redrops: [RD] };
      now = new Date('2027-03-15T12:00:00Z'); // Monday of the Re-Drop week
      expect(await code(edit('DEC-006', { lifecycle: 'live' }))).toBe(
        'CATALOG_REDROP_ONLY',
      );
      expect((await svc.detail('DEC-006')).relist).toEqual({
        allowed: false,
        redrop: { id: RD.id, name: RD.name, at: RD.at, open: false },
      });
    });

    it('Re-Drop relist allowed: once the Re-Drop that lists it is open', async () => {
      await edit('DEC-006', { lifecycle: 'archived' });
      storeCfg = { ...STORE_DEFAULTS, redrops: [RD] };
      now = new Date('2027-03-18T16:00:00Z');
      expect((await svc.detail('DEC-006')).relist?.allowed).toBe(true);
      await edit('DEC-006', { lifecycle: 'live' });
      expect(storeItem('DEC-006')).toBeDefined();
      expect(repo.rows.get('DEC-006')!.lifecycle).toBeNull();
      expect((await svc.detail('DEC-006')).relist).toBeNull();
    });
  });

  it('GDD items that are read only here, and never-sold items, refuse price / lifecycle edits', async () => {
    expect(await code(edit('CHR-001', { name: 'X' }))).toBe(
      'CATALOG_READ_ONLY',
    );
    expect(await code(edit('CAR-004-K1', { name: 'X' }))).toBe(
      'CATALOG_READ_ONLY',
    );
    expect(await code(edit('STK-001', { priceRc: 500 }))).toBe(
      'CATALOG_READ_ONLY',
    );
    expect(await code(edit('CAR-M01', { lifecycle: 'archived' }))).toBe(
      'CATALOG_READ_ONLY',
    );
    expect((await edit('STK-001', { name: 'Wheel Spin' })).data.name).toBe(
      'Wheel Spin',
    );
    expect(
      await code(
        edit('CAR-004', {
          rarity: 'epic',
          priceRc: null,
          priceRg: 3000,
          reason: 'x',
        }),
      ),
    ).toBe('CATALOG_INVALID');
  });

  it('an edit made on a stale read is refused (409 CATALOG_STALE)', async () => {
    await edit('DEC-006', { name: 'A' });
    expect(
      await code(svc.edit('DEC-006', { rev: 0, name: 'B' }, LIVE_OPS)),
    ).toBe('CATALOG_STALE');
  });

  describe('new items (ADM-15b "New item")', () => {
    const base = {
      description: null,
      modelCode: null,
      art: null,
      releaseAt: null,
    };

    it('takes the next free id of the prefix and its fixed asset id; Draft is not sold', async () => {
      expect(svc.nextId('RIM')).toMatchObject({
        code: 'RIM-014',
        assetId: 1014,
      });
      const res = await svc.create(
        {
          ...base,
          prefix: 'RIM',
          name: 'Falcon Mesh',
          rarity: 'rare',
          priceRc: 2500,
          priceRg: 250,
          lifecycle: 'draft',
        },
        LIVE_OPS,
      );
      expect(res.data).toMatchObject({
        code: 'RIM-014',
        assetId: 1014,
        lifecycle: 'draft',
        created: true,
      });
      expect(storeItem('RIM-014')).toBeUndefined();
      expect(svc.nextId('RIM').code).toBe('RIM-015');
      expect(assets.syncCatalogMirror).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'RIM-014' }),
      );
      // Draft → Live: on sale now (released at once), prices editable without sign-off before
      await edit('RIM-014', { priceRc: 2400, priceRg: 240 });
      expect(catalogItem('RIM-014')!.priceRc).toBe(2400);
      await edit('RIM-014', { lifecycle: 'live' });
      expect(storeItem('RIM-014')).toBeDefined();
      expect(repo.rows.get('RIM-014')!.releaseAt?.getTime()).toBe(
        now.getTime(),
      );
      // now Live: a price change needs sign-off
      const r = await edit('RIM-014', {
        priceRc: 2300,
        priceRg: 230,
        reason: 'live now',
      });
      expect(r.priceChange?.status).toBe('waiting');
    });

    it('refuses out-of-band prices, retired / reserved prefixes and a taken asset id', async () => {
      expect(
        await code(
          svc.create(
            {
              ...base,
              prefix: 'UGL',
              name: 'Glow',
              rarity: 'common',
              priceRc: 2000,
              priceRg: null,
              lifecycle: 'draft',
            },
            LIVE_OPS,
          ),
        ),
      ).toBe('CATALOG_INVALID');
      for (const prefix of ['PHO', 'MDL', 'RNC', 'EMO']) {
        expect(
          await code(
            svc.create(
              {
                ...base,
                prefix,
                name: 'X',
                rarity: 'rare',
                priceRc: 2500,
                priceRg: 250,
                lifecycle: 'draft',
              },
              LIVE_OPS,
            ),
          ),
        ).toBe('CATALOG_INVALID');
      }
      assets.refHolder.mockResolvedValueOnce({ exists: true, itemCode: null });
      expect(
        await code(
          svc.create(
            {
              ...base,
              prefix: 'TRL',
              name: 'Trail',
              rarity: 'common',
              priceRc: 600,
              priceRg: null,
              lifecycle: 'draft',
            },
            LIVE_OPS,
          ),
        ),
      ).toBe('CATALOG_INVALID');
      expect(repo.rows.size).toBe(0);
    });

    it('a new car comes with its kit (never sold) on its model, at the car price', async () => {
      const res = await svc.create(
        {
          ...base,
          prefix: 'CAR',
          name: 'Night Rider',
          rarity: 'epic',
          priceRc: null,
          priceRg: 3000,
          modelCode: 'MDL-001',
          lifecycle: 'scheduled',
          releaseAt: '2027-04-01T16:00:00.000Z',
        },
        LIVE_OPS,
      );
      expect(res.data).toMatchObject({
        code: 'CAR-036',
        assetId: 1036,
        lifecycle: 'scheduled',
        modelCode: 'MDL-001',
      });
      expect(res.data.kit.map((k) => k.code)).toEqual([
        'CAR-036-K1',
        'CAR-036-K2',
        'CAR-036-K3',
        'CAR-036-K4',
      ]);
      expect(catalogItem('CAR-036-K4')).toMatchObject({
        type: 'engine_sound',
        assetId: 5364,
        neverSold: true,
      });
      expect(storeItem('CAR-036')).toBeDefined(); // sold from its date
      expect(
        await code(
          svc.create(
            {
              ...base,
              prefix: 'CAR',
              name: 'Bad',
              rarity: 'epic',
              priceRc: null,
              priceRg: 2500,
              modelCode: 'MDL-001',
              lifecycle: 'draft',
            },
            LIVE_OPS,
          ),
        ),
      ).toBe('CATALOG_INVALID');
    });
  });

  it('checks panel: band, sign-off flag and issues, nothing written', async () => {
    const live = await svc.check({
      mode: 'edit',
      code: 'RIM-003',
      rev: 0,
      priceRc: 2200,
      priceRg: 220,
    });
    expect(live.data).toMatchObject({
      issues: [],
      signOff: true,
      band: { kind: 'band', rc: [2000, 10000], rg: [150, 1000] },
    });
    const bad = await svc.check({
      mode: 'edit',
      code: 'RIM-003',
      rev: 0,
      priceRg: 2000,
    });
    expect(bad.data.issues.join()).toContain('outside the rare band');
    const create = await svc.check({
      mode: 'create',
      prefix: 'RIM',
      name: 'X',
      description: null,
      rarity: 'rare',
      priceRc: 2500,
      priceRg: 250,
      modelCode: null,
      art: null,
      lifecycle: 'draft',
      releaseAt: null,
    });
    expect(create.data).toMatchObject({
      code: 'RIM-014',
      issues: [],
      artAttached: false,
    });
    expect(repo.rows.size).toBe(0);
    expect(repo.changes).toHaveLength(0);
  });

  it('BadRequest for an empty edit', async () => {
    await expect(
      svc.edit('DEC-006', { rev: 0 }, LIVE_OPS),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
