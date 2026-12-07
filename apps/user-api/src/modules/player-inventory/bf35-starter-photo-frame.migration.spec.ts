/**
 * BF35 migration (20261202120000-bf35StarterPhotoFrame): PHO-S01 / PFR-S01
 * catalog rows, NFR-001 retired, every account owns the starter photo / frame
 * and an empty slot equips them. Runs on a small in-memory stand-in for the
 * two collections (plan → up → up again → down).
 */
type Doc = Record<string, unknown>;

function get(doc: Doc, path: string): unknown[] {
  // values at a dotted path; arrays fan out (Mongo's `a.b` on an array of objects)
  let cur: unknown[] = [doc];
  for (const key of path.split('.')) {
    const next: unknown[] = [];
    for (const c of cur) {
      if (Array.isArray(c)) {
        for (const e of c)
          if (e && typeof e === 'object') next.push((e as Doc)[key]);
      } else if (c && typeof c === 'object') next.push((c as Doc)[key]);
    }
    cur = next.flatMap((v) =>
      Array.isArray(v) && key !== path.split('.').pop() ? v : [v],
    );
  }
  return cur;
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([path, cond]) => {
    const vals = get(doc, path);
    if (
      cond &&
      typeof cond === 'object' &&
      !Array.isArray(cond) &&
      !(cond instanceof Date)
    ) {
      const c = cond as Doc;
      if ('$ne' in c) return !vals.flat().some((v) => v === c.$ne);
      if ('$exists' in c)
        return vals.some((v) => v !== undefined) === c.$exists;
      return vals.some((v) => JSON.stringify(v) === JSON.stringify(cond));
    }
    if (cond === null)
      return (
        vals.length === 0 || vals.every((v) => v === null || v === undefined)
      );
    return vals.flat().some((v) => v === cond);
  });
}

function setPath(doc: Doc, path: string, value: unknown) {
  const keys = path.split('.');
  let cur = doc;
  for (const k of keys.slice(0, -1)) cur = (cur[k] ??= {}) as Doc;
  cur[keys[keys.length - 1]] = value;
}

function unsetPath(doc: Doc, path: string) {
  const keys = path.split('.');
  let cur = doc as Doc | undefined;
  for (const k of keys.slice(0, -1)) cur = cur?.[k] as Doc | undefined;
  if (cur) delete cur[keys[keys.length - 1]];
}

function apply(doc: Doc, update: Doc) {
  for (const [k, v] of Object.entries((update.$set as Doc) ?? {}))
    setPath(doc, k, v);
  for (const k of Object.keys((update.$unset as Doc) ?? {})) unsetPath(doc, k);
  for (const [k, v] of Object.entries((update.$push as Doc) ?? {})) {
    const arr = (get(doc, k)[0] as unknown[]) ?? [];
    setPath(doc, k, [...arr, v]);
  }
  for (const [k, cond] of Object.entries((update.$pull as Doc) ?? {})) {
    const arr = (get(doc, k)[0] as Doc[]) ?? [];
    setPath(
      doc,
      k,
      arr.filter((e) => !matches(e, cond as Doc)),
    );
  }
}

function collection(rows: Doc[]) {
  return {
    rows,
    findOne: async (f: Doc) => rows.find((r) => matches(r, f)) ?? null,
    find: (f: Doc) => ({
      toArray: async () => rows.filter((r) => matches(r, f)),
    }),
    updateOne: async (f: Doc, u: Doc, o?: { upsert?: boolean }) => {
      const hit = rows.find((r) => matches(r, f));
      if (hit) apply(hit, u);
      else if (o?.upsert)
        rows.push({
          _id: `new${rows.length}`,
          ...structuredClone((u.$setOnInsert as Doc) ?? {}),
        });
    },
    updateMany: async (f: Doc, u: Doc) => {
      for (const r of rows.filter((r) => matches(r, f))) apply(r, u);
    },
    deleteMany: async (f: Doc) => {
      const keep = rows.filter((r) => !matches(r, f));
      rows.length = 0;
      rows.push(...keep);
    },
  };
}

type Plan = { counts: Record<string, number>; rows: { clash: string[] } };
type Migration = {
  plan(db: unknown): Promise<Plan>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const m =
  require('../../../migrations/20261202120000-bf35StarterPhotoFrame.js') as Migration;

function db(assetData: Doc[], inventories: Doc[]) {
  const colls: Record<string, ReturnType<typeof collection>> = {
    assetData: collection(assetData),
    'player-inventory': collection(inventories),
  };
  return { collection: (name: string) => colls[name], colls };
}

const classic = () => ({
  _id: 'nfr001',
  assetType: 'name_frame',
  assetId: 0,
  assetName: { en: 'Classic Line' },
  metaData: { itemCode: 'NFR-001', catalogSource: 'store', priceRc: 300 },
  isActive: true,
});

describe('BF35 migration: starter photo / frame on every account', () => {
  it('plan: inserts both rows, retires NFR-001, grants + equips empty slots only', async () => {
    const d = db(
      [classic()],
      [
        {
          _id: 'a',
          eqpAvatar: null,
          eqpAvatarFrame: null,
          ownAvatars: [],
          ownAvatarFrames: [],
        },
        // a Captain who equipped a bought photo keeps it; only the empty frame slot is filled
        {
          _id: 'b',
          eqpAvatar: 1001,
          eqpAvatarFrame: -1,
          ownAvatars: [{ assetId: 1001 }],
          ownAvatarFrames: [],
        },
        { _id: 'c', ownNameFrames: [{ assetId: 0 }], eqpNameFrame: 0 },
      ],
    );
    const p = await m.plan(d);
    expect(p.rows.clash).toEqual([]);
    expect(p.counts).toMatchObject({
      accounts: 3,
      grantPhoto: 3,
      grantFrame: 3,
      equipPhoto: 2,
      equipFrame: 3,
      rowsInsert: 2,
      rowsRetire: 1,
      nfr001Owners: 1,
      nfr001Equipped: 1,
    });
  });

  it('up: owned + equipped, a chosen photo stays; NFR-001 never sold; twice = no change; down undoes it', async () => {
    const d = db(
      [classic()],
      [
        {
          _id: 'a',
          eqpAvatar: null,
          eqpAvatarFrame: null,
          ownAvatars: [],
          ownAvatarFrames: [],
        },
        {
          _id: 'b',
          eqpAvatar: 1001,
          eqpAvatarFrame: -1,
          ownAvatars: [{ assetId: 1001 }],
          ownAvatarFrames: [],
        },
      ],
    );
    await m.up(d);
    const [a, b] = d.colls['player-inventory'].rows;
    expect(a.eqpAvatar).toBe(901);
    expect(a.eqpAvatarFrame).toBe(901);
    expect(a.ownAvatars).toEqual([
      expect.objectContaining({ assetId: 901, source: 'starter' }),
    ]);
    expect(a.ownAvatarFrames).toEqual([
      expect.objectContaining({ assetId: 901, source: 'starter' }),
    ]);
    expect(b.eqpAvatar).toBe(1001);
    expect(b.eqpAvatarFrame).toBe(901);
    expect((b.ownAvatars as Doc[]).map((r) => r.assetId)).toEqual([1001, 901]);

    const rows = d.colls.assetData.rows;
    expect(rows.map((r) => (r.metaData as Doc).itemCode).sort()).toEqual([
      'NFR-001',
      'PFR-S01',
      'PHO-S01',
    ]);
    expect((await m.plan(d)).counts).toMatchObject({
      rowsUpdate: 0,
      rowsInsert: 0,
      rowsRetire: 0,
    });
    const pho = rows.find((r) => (r.metaData as Doc).itemCode === 'PHO-S01')!;
    expect(pho).toMatchObject({
      assetType: 'photo',
      assetId: 901,
      isActive: true,
    });
    expect(pho.metaData).toMatchObject({
      hidden: true,
      neverSold: true,
      catalogSource: 'starter',
    });
    const nfr = rows.find((r) => r._id === 'nfr001')!;
    expect(nfr.metaData).toMatchObject({
      hidden: true,
      neverSold: true,
      retired: true,
    });
    expect((nfr.metaData as Doc).priceRc).toBeUndefined();

    // a second run changes nothing
    const before = JSON.stringify(d.colls);
    await m.up(d);
    expect(JSON.stringify(d.colls)).toBe(before);
    expect((await m.plan(d)).counts).toMatchObject({
      grantPhoto: 0,
      grantFrame: 0,
      equipPhoto: 0,
      equipFrame: 0,
    });

    await m.down(d);
    const [a2, b2] = d.colls['player-inventory'].rows;
    expect([
      a2.eqpAvatar,
      a2.eqpAvatarFrame,
      a2.ownAvatars,
      a2.ownAvatarFrames,
    ]).toEqual([null, null, [], []]);
    expect([b2.eqpAvatar, b2.eqpAvatarFrame]).toEqual([1001, null]);
    expect(
      d.colls.assetData.rows.map((r) => (r.metaData as Doc).itemCode),
    ).toEqual(['NFR-001']);
    expect(d.colls.assetData.rows[0].metaData).toEqual({
      itemCode: 'NFR-001',
      catalogSource: 'store',
      priceRc: 300,
    });
  });

  it('a different item at photo 901 stops the migration before any write', async () => {
    const d = db(
      [
        {
          _id: 'x',
          assetType: 'photo',
          assetId: 901,
          assetName: { en: 'Other' },
          metaData: {},
        },
      ],
      [{ _id: 'a', eqpAvatar: null }],
    );
    await expect(m.up(d)).rejects.toThrow(/clash/);
    expect(d.colls['player-inventory'].rows[0].eqpAvatar).toBeNull();
  });
});
