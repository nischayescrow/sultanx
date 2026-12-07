import { gstMonth, prevMonth } from './store-retro-admin.service';

describe('ADM-13 retro veto month (Surfacing #25, A12)', () => {
  it('reads the month on the GST clock', () => {
    // 31 Dec 2026 21:00 UTC = 1 Jan 2027 01:00 GST.
    expect(gstMonth(Date.parse('2026-12-31T21:00:00.000Z'))).toBe('2027-01');
    expect(gstMonth(Date.parse('2026-12-31T19:59:00.000Z'))).toBe('2026-12');
  });

  it('steps back one month across a year end', () => {
    expect(prevMonth('2027-01')).toBe('2026-12');
    expect(prevMonth('2027-03')).toBe('2027-02');
    expect(prevMonth('2027-10')).toBe('2027-09');
  });
});
