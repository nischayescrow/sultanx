import { STORE_DEFAULTS, storeSchema } from '../../config/keys/store.schema';
import {
  SOFT_LAUNCH_AT,
  currentDrop,
  defaultDrops,
  type DropDef,
} from './store-calendar';

/* eslint-disable @typescript-eslint/no-require-imports */
type Drop = DropDef;
type Res = {
  next: { drops: Drop[] } | null;
  change?: { drop: string; car: string; from: string; to: string };
  why?: string;
};
const migration =
  require('../../../../migrations/20261128120000-bf33StoreDrop02Jan7.js') as {
    upgrade: (payload: unknown) => Res;
  };

const OLD_DROP_02 = '2027-01-14T16:00:00.000Z'; // Thu 14 Jan 8 PM GST
const NEW_DROP_02 = '2027-01-07T16:00:00.000Z'; // Thu 7 Jan 8 PM GST

/** The live payload after BF28, before BF33 (dev `store` v3). */
const before = () => ({
  ...STORE_DEFAULTS,
  drops: defaultDrops().map((d) =>
    d.cars.includes('CAR-005') ? { ...d, at: OLD_DROP_02 } : d,
  ),
});

describe('BF33 · migration bf33StoreDrop02Jan7 (Year-1 Drop Calendar W2, Ashish §57 #1)', () => {
  it('moves Drop 02 (CAR-005 Stallion Gold) from Thu 14 Jan to Thu 7 Jan 8 PM GST; other drops stay', () => {
    const old = before();
    const res = migration.upgrade(old);
    expect(res.change).toEqual({
      drop: 'DROP-02',
      car: 'CAR-005',
      from: OLD_DROP_02,
      to: NEW_DROP_02,
    });
    const next = res.next!;
    expect(next.drops.find((d) => d.id === 'DROP-02')!.at).toBe(NEW_DROP_02);
    expect(next.drops.filter((d) => d.id !== 'DROP-02')).toEqual(
      old.drops.filter((d) => d.id !== 'DROP-02'),
    );
    // Still a valid store config (Thursday, the drop hour).
    expect(storeSchema.safeParse(next).success).toBe(true);
  });

  it('schedule: Drop 01 live Fri 1 Jan (soft launch) → Drop 02 live Thu 7 Jan', () => {
    const drops = migration.upgrade(before()).next!.drops;
    const t = (iso: string) => new Date(iso);
    expect(currentDrop(drops, t(SOFT_LAUNCH_AT))?.drop.id).toBe('DROP-01');
    expect(
      currentDrop(drops, t('2027-01-07T15:59:59.999Z'))?.endsAt.toISOString(),
    ).toBe(NEW_DROP_02);
    expect(currentDrop(drops, t(NEW_DROP_02))?.drop.id).toBe('DROP-02');
    expect(
      currentDrop(drops, t('2027-01-10T12:00:00.000Z'))?.drop.cars,
    ).toEqual(['CAR-005']);
    // Before the migration, Drop 01 ran on to 14 Jan.
    expect(
      currentDrop(before().drops, t('2027-01-10T12:00:00.000Z'))?.drop.id,
    ).toBe('DROP-01');
  });

  it('moves only the date: a drop stored at another hour keeps that hour (EX-011 owns the hour)', () => {
    const old = before();
    old.drops = old.drops.map((d) =>
      d.id === 'DROP-02' ? { ...d, at: '2027-01-14T17:00:00.000Z' } : d,
    ); // 9 PM GST
    expect(migration.upgrade(old).change?.to).toBe('2027-01-07T17:00:00.000Z');
  });

  it('a second run changes nothing; a Drop 02 live ops moved, or a 7 Jan clash, is kept', () => {
    const once = migration.upgrade(before()).next!;
    expect(migration.upgrade(once).next).toBeNull();
    expect(migration.upgrade(once).why).toBe('already on 7 Jan');

    const moved = before();
    moved.drops = moved.drops.map((d) =>
      d.id === 'DROP-02' ? { ...d, at: '2027-01-21T16:00:00.000Z' } : d,
    );
    expect(migration.upgrade(moved).next).toBeNull();

    const clash = before();
    clash.drops = [
      ...clash.drops,
      {
        id: 'DROP-99',
        name: 'X',
        cars: ['CAR-006'],
        accessories: [],
        at: NEW_DROP_02,
      },
    ];
    expect(migration.upgrade(clash).next).toBeNull();
    expect(migration.upgrade(clash).why).toMatch(/DROP-99/);

    expect(migration.upgrade({ drops: [] }).next).toBeNull();
    expect(migration.upgrade(null).next).toBeNull();
  });

  it('the code default already has Drop 02 on 7 Jan (new databases)', () => {
    expect(migration.upgrade(STORE_DEFAULTS).next).toBeNull();
    expect(
      STORE_DEFAULTS.drops.find((d) => d.cars.includes('CAR-005'))!.at,
    ).toBe(NEW_DROP_02);
  });
});
