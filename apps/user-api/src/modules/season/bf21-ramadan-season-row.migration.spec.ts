import { ClockService } from '../clock/clock.service';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';

type Row = Record<string, any>;
type Db = { collection(name: string): unknown };
type Migration = {
  TAG: string;
  RAMADAN: Row;
  plan(db: Db): Promise<{ insert: Row | null; why: string | null }>;
  up(db: Db): Promise<void>;
  down(db: Db): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration: Migration = require('../../../migrations/20261130100000-bf21RamadanSeasonRow.js');

/** In-memory `seasons` collection (findOne / insertOne / deleteOne). */
function fakeDb(rows: Row[]) {
  const matches = (row: Row, q: Row) =>
    Object.entries(q).every(([k, v]) => row[k] === v);
  const coll = {
    findOne: async (q: Row) => rows.find((r) => matches(r, q)) ?? null,
    insertOne: async (doc: Row) => {
      rows.push(doc);
    },
    deleteOne: async (q: Row) => {
      const i = rows.findIndex((r) => matches(r, q));
      if (i >= 0) rows.splice(i, 1);
    },
  };
  return { db: { collection: () => coll } as Db, rows };
}

const s1 = {
  seasonId: 1,
  name: { en: 'Season 1' },
  startDate: new Date('2026-10-01T00:00:00Z'),
  endDate: new Date('2099-12-31T23:59:59Z'),
  isActive: true,
};

describe('BF21 migration: Ramadan-season row in `seasons` (Maulik §95.24)', () => {
  it('matches season_calendar Season 2 (Feb–Mar 2027, Asia/Riyadh)', () => {
    const { start, end } = new ClockService().seasonBounds(
      2,
      SEASON_CALENDAR_DEFAULTS.seasons,
    );
    expect(migration.RAMADAN.startDate).toEqual(start);
    // Admin rows end at 23:59:59 on the last day; the reset is at `end`.
    expect(end.getTime() - migration.RAMADAN.endDate.getTime()).toBe(1000);
    expect(migration.RAMADAN.name.en).toBe(
      SEASON_CALENDAR_DEFAULTS.seasons[1].name?.en,
    );
  });

  it('plan is read-only; up inserts once; a second up changes nothing', async () => {
    const { db, rows } = fakeDb([{ ...s1 }]);
    expect((await migration.plan(db)).insert).toMatchObject({ seasonId: 2 });
    expect(rows).toHaveLength(1);
    await migration.up(db);
    await migration.up(db);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      seasonId: 2,
      isActive: true,
      migration: migration.TAG,
    });
    expect(rows[0]).toEqual(s1);
  });

  it('keeps an existing seasonId 2 made by an admin; down never deletes it', async () => {
    const adminRow = { ...migration.RAMADAN, name: { en: 'Admin S2' } };
    const { db, rows } = fakeDb([{ ...s1 }, adminRow]);
    expect((await migration.plan(db)).why).toMatch(/already exists/);
    await migration.up(db);
    await migration.down(db);
    expect(rows).toEqual([s1, adminRow]);
  });

  it('down deletes only the row it added', async () => {
    const { db, rows } = fakeDb([{ ...s1 }]);
    await migration.up(db);
    await migration.down(db);
    expect(rows).toEqual([s1]);
  });
});
