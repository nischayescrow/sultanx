import { AssetType } from '../../assetData/schemas/assetData.schema';
import { STORE_DEFAULTS } from '../../config/keys/store.schema';
import { canRent, canTestDrive } from '../rental/rental-rules';
import {
  DAY_MS,
  GST_OFFSET_MS,
  defaultDrops,
  gstWeekdayHour,
  nextRedropSlot,
  redropNoticeFrom,
  redropScheduleIssues,
  redropSlot,
  redropSlotIssue,
} from './store-calendar';
import {
  STORE_ITEMS,
  limitedResting,
  releaseIndex,
  saleBlock,
} from './store-items';

/** GST wall clock → instant ('2027-03-18 20:00' GST). */
const gst = (day: string, hour = 20, min = 0) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour, min) - GST_OFFSET_MS);
};
const gstDay = (at: Date) =>
  new Date(at.getTime() + GST_OFFSET_MS).toISOString().slice(0, 10);

describe('BF18 · Re-Drop schedule: the 3rd Thursday of each month (Store Design #13)', () => {
  it('is the 3rd Thursday at 8 PM GST, alongside that week’s drop', () => {
    const cases: [number, number, string][] = [
      [2027, 0, '2027-01-21'],
      [2027, 1, '2027-02-18'],
      [2027, 2, '2027-03-18'],
      [2027, 11, '2027-12-16'],
      [2028, 0, '2028-01-20'],
    ];
    for (const [y, m, day] of cases) {
      const at = redropSlot(y, m);
      expect(gstDay(at)).toBe(day);
      expect(gstWeekdayHour(at)).toEqual({ weekday: 4, hour: 20 });
      expect(at.toISOString()).toBe(gst(day).toISOString());
    }
  });

  it('months whose 1st is a Thursday: the 15th, not the 22nd', () => {
    for (const [y, m] of [
      [2026, 0], // 1 Jan 2026
      [2026, 9], // 1 Oct 2026
      [2027, 3], // 1 Apr 2027
      [2027, 6], // 1 Jul 2027
      [2028, 5], // 1 Jun 2028
    ]) {
      expect(
        gstWeekdayHour(gst(`${y}-${String(m + 1).padStart(2, '0')}-01`, 12))
          .weekday,
      ).toBe(4);
      expect(gstDay(redropSlot(y, m))).toBe(
        `${y}-${String(m + 1).padStart(2, '0')}-15`,
      );
    }
  });

  it('a month whose 1st is a Friday: the 21st', () => {
    // 1 Jan 2027 is a Friday
    expect(gstDay(redropSlot(2027, 0))).toBe('2027-01-21');
  });

  it('next slot: this month’s until it opens, then next month’s (also over the year end)', () => {
    expect(gstDay(nextRedropSlot(gst('2027-03-01', 0)))).toBe('2027-03-18');
    expect(gstDay(nextRedropSlot(gst('2027-03-18', 19, 59)))).toBe(
      '2027-03-18',
    );
    // at the opening instant it is no longer "next"
    expect(gstDay(nextRedropSlot(gst('2027-03-18', 20)))).toBe('2027-04-15');
    expect(gstDay(nextRedropSlot(gst('2027-12-20', 9)))).toBe('2028-01-20');
    // the GST month decides: 31 Mar 22:00 UTC is already 1 Apr in GST
    expect(gstDay(nextRedropSlot(new Date('2027-03-31T22:00:00.000Z')))).toBe(
      '2027-04-15',
    );
  });

  it('follows the admin drop weekday / hour', () => {
    // drop day moved to Friday 6 PM GST: the 3rd Friday of March 2027 = 19th
    const at = redropSlot(2027, 2, 5, 18);
    expect(gstDay(at)).toBe('2027-03-19');
    expect(gstWeekdayHour(at)).toEqual({ weekday: 5, hour: 18 });
  });

  it('flags a Re-Drop off its slot or with an id for another month', () => {
    const ok = { id: 'RD-2027-04', at: gst('2027-04-15').toISOString() };
    expect(redropSlotIssue(ok)).toBeNull();
    // the 22nd = the 4th Thursday when the 1st is a Thursday
    expect(
      redropSlotIssue({
        id: 'RD-2027-04',
        at: gst('2027-04-22').toISOString(),
      }),
    ).toMatch(/3rd drop day/);
    expect(
      redropSlotIssue({
        id: 'RD-2027-04',
        at: gst('2027-04-15', 16).toISOString(),
      }),
    ).toMatch(/3rd drop day/);
    expect(redropSlotIssue({ id: 'RD-2027-05', at: ok.at })).toMatch(
      /id RD-2027-04/,
    );
  });

  it('store write guard: new / moved Re-Drops only; saved rows stay; one per month', () => {
    const cfg = (redrops: { id: string; at: string }[]) => ({
      drop_weekday: STORE_DEFAULTS.drop_weekday,
      drop_hour_gst: STORE_DEFAULTS.drop_hour_gst,
      redrops,
    });
    const legacy = { id: 'RD-2027-03', at: gst('2027-03-04').toISOString() };
    const good = { id: 'RD-2027-04', at: gst('2027-04-15').toISOString() };
    // a row saved before BF18 does not block an unrelated edit
    expect(redropScheduleIssues(cfg([legacy, good]), cfg([legacy]))).toEqual(
      [],
    );
    // a new one off its slot is refused
    const bad = { id: 'RD-2027-05', at: gst('2027-05-27').toISOString() };
    expect(redropScheduleIssues(cfg([bad]), cfg([]))).toEqual([
      { path: 'redrops.0.at', message: expect.stringMatching(/3rd drop day/) },
    ]);
    // moving a saved one re-checks it
    const moved = { ...legacy, at: gst('2027-03-11').toISOString() };
    expect(redropScheduleIssues(cfg([moved]), cfg([legacy]))).toHaveLength(1);
    // two in one month
    const twin = { id: 'RD-2027-04b', at: good.at };
    expect(
      redropScheduleIssues(cfg([good, twin]), cfg([good, twin])).map(
        (i) => i.path,
      ),
    ).toEqual(['redrops.1.id']);
  });

  it('NT-013 goes out from Monday 00:00 GST of the Re-Drop week', () => {
    const at = gst('2027-03-18').toISOString();
    expect(redropNoticeFrom({ at }).toISOString()).toBe(
      gst('2027-03-15', 0).toISOString(),
    );
    // 1st-is-Thursday month: the 15th → Monday the 12th
    expect(
      redropNoticeFrom({ at: gst('2027-04-15').toISOString() }).toISOString(),
    ).toBe(gst('2027-04-12', 0).toISOString());
  });
});

describe('BF18 · a Re-Drop week is a sale window for Limited items (Car Trial #13, Store Design #8)', () => {
  const drops = defaultDrops();
  const rel = releaseIndex(drops);
  const none = new Set<string>();

  it('a Limited car: rentable and test-drivable in its drop week and its Re-Drop week only', () => {
    const car = STORE_ITEMS.find(
      (i) => i.type === AssetType.CAR_SKIN && i.limited,
    );
    expect(car).toBeDefined();
    const released = rel.releasedAt(car!.code)!;
    const inWindow = new Date(released.getTime() + DAY_MS);
    const after = new Date(released.getTime() + 8 * DAY_MS);
    const later = new Date(released.getTime() + 90 * DAY_MS);
    // drop week: on sale
    expect(saleBlock(car!.code, rel, inWindow, none, none)).toBeNull();
    expect(canRent(car!, null)).toBe(car!.priceRg !== null);
    expect(canTestDrive(car!, null)).toBe(true);
    // after its window it rests in the Archive: never rented / test-driven
    const ended = saleBlock(car!.code, rel, after, none, none);
    expect(ended).toBe('LIMITED_ENDED');
    expect(canRent(car!, ended)).toBe(false);
    expect(canTestDrive(car!, ended)).toBe(false);
    expect(canRent(car!, 'RESTING')).toBe(false);
    // its Re-Drop week counts as a sale window
    const back = saleBlock(car!.code, rel, later, none, new Set([car!.code]));
    expect(back).toBeNull();
    expect(canRent(car!, back)).toBe(car!.priceRg !== null);
    expect(canTestDrive(car!, back)).toBe(true);
  });

  it('Royal accessories (§30 #6): sold in the launch week, then in the Archive until a Re-Drop', () => {
    const royal = [
      'EXH-006',
      'UGL-006',
      'DEC-010',
      'TRL-007',
      'RIM-007',
      'CHR-005',
      'PFR-006',
      'TTL-011',
      'DEC-039',
    ];
    const launch = rel.launch!;
    const day1 = new Date(launch.getTime() + DAY_MS);
    const day8 = new Date(launch.getTime() + 8 * DAY_MS);
    const resting = limitedResting(rel, day8, none).map((r) => r.code);
    for (const code of royal) {
      const item = STORE_ITEMS.find((i) => i.code === code);
      expect(item?.limited).toBe(true);
      expect(saleBlock(code, rel, day1, none, none)).toBeNull();
      expect(saleBlock(code, rel, day8, none, none)).toBe('LIMITED_ENDED');
      expect(resting).toContain(code);
      expect(saleBlock(code, rel, day8, none, new Set([code]))).toBeNull();
    }
  });
});
