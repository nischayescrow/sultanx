import {
  HELP_CENTRE_DEFAULTS,
  helpCentreSchema,
} from './keys/help-centre.schema';
import { TicketCategory } from '@/modules/support/types/support.types';

type Doc = Record<string, unknown>;
type Article = { id: string; title: { en: string; ar: string | null } };
type Topic = { category: string; articles: Article[] };
type Migration = {
  CANCEL_TITLE: string;
  RENTAL: Article;
  upgrade(p: unknown): { payload: { topics: Topic[] }; changes: Doc[] } | null;
  plan(db: unknown): Promise<Record<string, unknown>>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261212130000-bf53HelpCentrePurchases.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Just enough of the Mongo driver for this migration (`config_entries`). */
function fakeDb(rows: Doc[]) {
  let id = 0;
  const matches = (d: Doc, q: Doc) =>
    Object.entries(q).every(([k, v]) => d[k] === v);
  const coll = {
    findOne: async (q: Doc) => rows.find((d) => matches(d, q)) ?? null,
    find: (q: Doc) => {
      let list = rows.filter((d) => matches(d, q));
      const cursor = {
        sort: (s: { version: number }) => {
          list = [...list].sort(
            (a, b) =>
              s.version * ((a.version as number) - (b.version as number)),
          );
          return cursor;
        },
        limit: (n: number) => {
          list = list.slice(0, n);
          return cursor;
        },
        toArray: async () => list,
      };
      return cursor;
    },
    insertOne: async (doc: Doc) => {
      rows.push({ _id: `new-${++id}`, ...doc });
    },
    updateOne: async (q: Doc, u: { $set: Doc }) => {
      const row = rows.find((d) => matches(d, q));
      if (row) Object.assign(row, u.$set);
    },
    deleteOne: async (q: Doc) => {
      const i = rows.findIndex((d) => matches(d, q));
      if (i >= 0) rows.splice(i, 1);
    },
  };
  return { collection: () => coll };
}

const purchasesOf = (payload: { topics: Topic[] }) =>
  payload.topics.find((t) => t.category === TicketCategory.PURCHASES)!;

/** The stored dev version QA read: the pre-rename title and three articles. */
function storedPreBf53() {
  const payload = JSON.parse(JSON.stringify(HELP_CENTRE_DEFAULTS)) as {
    topics: Topic[];
  };
  const p = purchasesOf(payload);
  p.articles = p.articles.filter((a) => a.id !== 'rental_lease_ended');
  p.articles.find((a) => a.id === 'cancel_circle_vault')!.title.en =
    'Cancel Sultan’s Circle or a Vault';
  return payload;
}

describe('BF53 TC-906 migration · help_centre Purchases articles', () => {
  it('upgrade: the VIP title and the rental article after it; null on a second pass', () => {
    const stored = storedPreBf53();
    const up = migration.upgrade(stored)!;
    expect(purchasesOf(up.payload).articles.map((a) => a.title.en)).toEqual(
      purchasesOf(
        HELP_CENTRE_DEFAULTS as unknown as { topics: Topic[] },
      ).articles.map((a) => a.title.en),
    );
    expect(up.changes).toHaveLength(2);
    expect(helpCentreSchema.safeParse(up.payload).success).toBe(true);
    // other topics are the same objects (Live Ops edits stay)
    expect(up.payload.topics[0]).toBe(stored.topics[0]);
    expect(migration.upgrade(up.payload)).toBeNull();
    expect(
      migration.upgrade(HELP_CENTRE_DEFAULTS as unknown as Doc),
    ).toBeNull();
    expect(migration.upgrade(null)).toBeNull();
  });

  it('keeps a Live Ops title that already says VIP Circle and an Arabic title', () => {
    const stored = storedPreBf53();
    const cancel = purchasesOf(stored).articles.find(
      (a) => a.id === 'cancel_circle_vault',
    )!;
    cancel.title = { en: 'Cancel your VIP Circle', ar: 'نص' };
    const up = migration.upgrade(stored)!;
    const next = purchasesOf(up.payload).articles;
    expect(next.find((a) => a.id === 'cancel_circle_vault')!.title).toEqual({
      en: 'Cancel your VIP Circle',
      ar: 'نص',
    });
    expect(next.map((a) => a.id)).toContain(migration.RENTAL.id);
  });

  it('up adds one active version and retires the old one; down puts it back', async () => {
    const rows: Doc[] = [
      {
        _id: 'help-1',
        key: 'help_centre',
        version: 1,
        status: 'active',
        payload: storedPreBf53(),
      },
    ];
    const db = fakeDb(rows);
    await migration.up(db);
    const active = rows.filter(
      (r) => r.key === 'help_centre' && r.status === 'active',
    );
    expect(active).toHaveLength(1);
    expect(active[0].version).toBe(2);
    expect(rows.find((r) => r.version === 1)!.status).toBe('retired');
    expect(
      purchasesOf(active[0].payload as { topics: Topic[] }).articles,
    ).toHaveLength(4);

    await migration.up(db); // second run: nothing to do
    expect(rows).toHaveLength(2);

    await migration.down(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('active');
  });

  it('does nothing without a stored version (the code default serves the board list)', async () => {
    const rows: Doc[] = [];
    await migration.up(fakeDb(rows));
    expect(rows).toHaveLength(0);
  });
});
