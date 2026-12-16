import {
  SEASON_CALENDAR_DEFAULTS,
  type SeasonCalendarConfig,
} from './season-calendar.schema';
import { startedSeasonChanges } from './season-calendar.guard';

const base = (): SeasonCalendarConfig =>
  structuredClone(SEASON_CALENDAR_DEFAULTS);

describe('startedSeasonChanges (BF68 B1)', () => {
  // Defaults: 1 = 2027-01 (1 month), 2 = 2027-02 (2 months), 3 = 2027-04.
  it('nothing has started before January 2027: any change is allowed', () => {
    const next = base();
    next.seasons[0].months = 2;
    expect(startedSeasonChanges(next, base(), '2026-12')).toEqual([]);
  });

  it('no change: nothing to refuse', () => {
    expect(startedSeasonChanges(base(), base(), '2027-03')).toEqual([]);
  });

  it('a started season cannot change (length, passes, start or name)', () => {
    const months = base();
    months.seasons[1].months = 3;
    expect(startedSeasonChanges(months, base(), '2027-02')).toEqual([
      'season 2: a started season cannot be changed',
    ]);
    const name = base();
    name.seasons[0].name = { en: 'Soft launch', ar: null };
    expect(startedSeasonChanges(name, base(), '2027-01')).toEqual([
      'season 1: a started season cannot be changed',
    ]);
  });

  it('a past season is locked too', () => {
    const next = base();
    next.seasons[0].passes = 1;
    next.seasons[0].start = '2027-01';
    next.seasons[0].months = 1;
    // Same values: allowed. A different pass count would be refused.
    expect(startedSeasonChanges(next, base(), '2027-03')).toEqual([]);
    next.seasons[0].name = { en: 'X', ar: null };
    expect(startedSeasonChanges(next, base(), '2027-03')).toHaveLength(1);
  });

  it('a started season cannot be removed', () => {
    const next = base();
    next.seasons = next.seasons.slice(0, 1);
    expect(startedSeasonChanges(next, base(), '2027-02')).toEqual([
      'season 2: a started season cannot be removed',
    ]);
  });

  it('a season that has not started may change or go; new seasons may be added', () => {
    const next = base();
    next.seasons[2].months = 3;
    next.seasons[2].passes = 3;
    next.seasons.push({ id: 4, start: '2027-07', months: 2, passes: 2 });
    expect(startedSeasonChanges(next, base(), '2027-02')).toEqual([]);
    const removed = base();
    removed.seasons = removed.seasons.slice(0, 2);
    expect(startedSeasonChanges(removed, base(), '2027-02')).toEqual([]);
  });

  it('an unset name and a null name are the same', () => {
    const next = base();
    next.seasons[0].name = null;
    expect(startedSeasonChanges(next, base(), '2027-03')).toEqual([]);
  });
});
