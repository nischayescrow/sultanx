import { STORE_DEFAULTS, storeSchema } from '../../config/keys/store.schema';
import { SOFT_LAUNCH_AT, defaultDrops } from './store-calendar';

/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../../migrations/20261127100000-bf28StoreDrop01Launch.js') as {
    upgrade: (
      payload: unknown,
    ) => { drops: { id: string; at: string }[] } | null;
  };

/** The live payload before BF28: Drop 01 on the old catalog date (Thu 7 Jan 8 PM GST). */
const oldPayload = () => ({
  ...STORE_DEFAULTS,
  drops: defaultDrops().map((d, i) =>
    i === 0 ? { ...d, at: '2027-01-07T16:00:00.000Z' } : d,
  ),
});

describe('BF28 · migration bf28StoreDrop01Launch (Store Design #21)', () => {
  it('moves Drop 01 (CAR-002 / 003 / 004) to soft launch, 1 Jan 2027 00:00 Riyadh; other drops stay', () => {
    const before = oldPayload();
    const next = migration.upgrade(before)!;
    expect(next.drops[0]).toMatchObject({ id: 'DROP-01', at: SOFT_LAUNCH_AT });
    expect(next.drops.slice(1)).toEqual(before.drops.slice(1));
    // The result is a valid store config (launch drop off the Thursday slot).
    expect(storeSchema.safeParse(next).success).toBe(true);
  });

  it('a second run changes nothing; a Drop 01 live ops already moved stays', () => {
    const once = migration.upgrade(oldPayload())!;
    expect(migration.upgrade(once)).toBeNull();
    const moved = oldPayload();
    moved.drops[0] = { ...moved.drops[0], at: '2027-01-01T06:00:00.000Z' };
    expect(migration.upgrade(moved)).toBeNull();
    expect(migration.upgrade({ drops: [] })).toBeNull();
    expect(migration.upgrade(null)).toBeNull();
  });
});
