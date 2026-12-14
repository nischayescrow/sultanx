/**
 * BF53 migration (20261212120000-bf53AchTiersKept), QA TC-277: tiers already
 * paid (achievement_tier grants) go back into `unlockedTiers`. Runs on a small
 * in-memory stand-in for the two collections (plan → up → up again → down).
 */
type Doc = Record<string, any>;
type Migration = {
  plan(db: unknown): Promise<{ counts: Record<string, number> }>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261212120000-bf53AchTiersKept.js') as Migration;

const parentOf = (doc: Doc, path: string, make: boolean) => {
  const keys = path.split('.');
  let cur = doc;
  for (const k of keys.slice(0, -1)) {
    if (cur[k] == null) {
      if (!make) return { cur: undefined, last: keys[keys.length - 1] };
      cur[k] = {};
    }
    cur = cur[k];
  }
  return { cur, last: keys[keys.length - 1] };
};

const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([k, v]) => {
    const { cur, last } = parentOf(doc, k, false);
    const val = cur?.[last];
    if (v && typeof v === 'object' && '$in' in v) {
      return (v.$in as unknown[]).some((x) => String(x) === String(val));
    }
    if (v && typeof v === 'object' && '$exists' in v) {
      return (val !== undefined) === v.$exists;
    }
    return String(val) === String(v);
  });

function fakeDb(seed: Record<string, Doc[]>) {
  const store: Record<string, Doc[]> = {};
  for (const [k, docs] of Object.entries(seed)) {
    store[k] = docs.map((d) => structuredClone(d));
  }
  const coll = (name: string) => {
    const docs = (store[name] ??= []);
    return {
      find: (f: Doc) => ({
        toArray: async () =>
          docs.filter((d) => matches(d, f)).map((d) => structuredClone(d)),
      }),
      updateOne: async (f: Doc, u: Doc) => {
        const doc = docs.find((d) => matches(d, f));
        if (!doc) return;
        for (const [p, v] of Object.entries(u.$set ?? {})) {
          const { cur, last } = parentOf(doc, p, true);
          cur[last] = v;
        }
        for (const [p, v] of Object.entries(u.$addToSet ?? {})) {
          const { cur, last } = parentOf(doc, p, true);
          const arr: unknown[] = (cur[last] ??= []);
          for (const x of (v as { $each: unknown[] }).$each) {
            if (!arr.includes(x)) arr.push(x);
          }
        }
        for (const [p, v] of Object.entries(u.$pull ?? {})) {
          const { cur, last } = parentOf(doc, p, false);
          if (cur?.[last]) {
            cur[last] = (cur[last] as unknown[]).filter(
              (x) => !(v as { $in: unknown[] }).$in.includes(x),
            );
          }
        }
        for (const p of Object.keys(u.$unset ?? {})) {
          const { cur, last } = parentOf(doc, p, false);
          if (cur) delete cur[last];
        }
      },
    };
  };
  return { db: { collection: coll }, store };
}

const at = (iso: string) => new Date(iso);
const task = (
  value: number,
  unlockedTiers: number[],
  unlockedAt: Doc = {},
) => ({
  value,
  unlockedTiers,
  unlockedAt,
});

function seed() {
  return {
    reward_grants: [
      // PC-3's Captain: ACH-002 Bronze paid, then the loss reset the streak
      {
        userId: 'u1',
        kind: 'achievement_tier',
        meta: { achId: 'ACH-002', tier: 1 },
        createdAt: at('2026-12-11T16:02:00Z'),
      },
      // already in unlockedTiers: nothing to add
      {
        userId: 'u1',
        kind: 'achievement_tier',
        meta: { achId: 'ACH-001', tier: 1 },
        createdAt: at('2026-12-10T10:00:00Z'),
      },
      // no progress doc: skipped
      {
        userId: 'u2',
        kind: 'achievement_tier',
        meta: { achId: 'ACH-003', tier: 1 },
        createdAt: at('2026-12-10T10:00:00Z'),
      },
      { userId: 'u1', kind: 'mission', meta: { achId: 'ACH-002', tier: 2 } },
      {
        userId: 'u1',
        kind: 'achievement_tier',
        meta: { achId: 'ACH-999', tier: 1 },
      },
    ],
    'achievement-progress': [
      {
        _id: 'p1',
        userId: 'u1',
        tasks: {
          WIN_DUELS: task(3, [1], { 1: at('2026-12-10T10:00:00Z') }),
          WIN_IN_ROW: task(0, []),
        },
      },
    ],
  };
}

describe('BF53 migration · achievement tiers kept (TC-277)', () => {
  it('plan counts the tiers to put back', async () => {
    const { db } = fakeDb(seed());
    expect((await migration.plan(db)).counts).toEqual({
      grants: 4,
      unknownGrants: 1,
      players: 2,
      withoutProgressDoc: 1,
      docsToFix: 1,
      tiersToAdd: 1,
    });
  });

  it('up puts the paid ACH-002 Bronze back with its grant time; a second run adds nothing; down undoes only what it added', async () => {
    const { db, store } = fakeDb(seed());
    await migration.up(db);
    const doc = () => store['achievement-progress'][0];
    expect(doc().tasks.WIN_IN_ROW).toEqual(
      task(0, [1], { 1: at('2026-12-11T16:02:00Z') }),
    );
    expect(doc().tasks.WIN_DUELS).toEqual(
      task(3, [1], { 1: at('2026-12-10T10:00:00Z') }),
    );
    expect(doc().bf53).toEqual({
      addedTiers: ['WIN_IN_ROW:1'],
      addedAt: ['WIN_IN_ROW:1'],
    });

    const once = structuredClone(doc());
    await migration.up(db);
    expect(doc()).toEqual(once);
    expect((await migration.plan(db)).counts.tiersToAdd).toBe(0);

    await migration.down(db);
    expect(doc().tasks.WIN_IN_ROW).toEqual(task(0, []));
    expect(doc().tasks.WIN_DUELS).toEqual(
      task(3, [1], { 1: at('2026-12-10T10:00:00Z') }),
    );
    expect(doc().bf53).toBeUndefined();
  });
});
