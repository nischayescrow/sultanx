import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import {
  boostMultiplierAt,
  calendarReady,
  calendarRewards,
  calendarStates,
  claimableDay,
  eventDay,
  eventPhase,
  eventSetPrice,
  scheduledEvents,
  withinOneSeason,
} from './live-events.rules';
import { fixtureConfig, fixtureEvent } from './live-events.fixtures';

const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
const at = (iso: string) => new Date(iso);

describe('live-events rules (M24)', () => {
  it('event phase: upcoming, live, ended', () => {
    const e = fixtureConfig([fixtureEvent({ id: 'a' })]).events[0];
    expect(eventPhase(e, at('2027-01-09T23:59:59Z'))).toBe('upcoming');
    expect(eventPhase(e, at('2027-01-10T00:00:00Z'))).toBe('live');
    expect(eventPhase(e, at('2027-01-20T00:00:00Z'))).toBe('ended');
  });

  it('Live Events #1: an event crossing a season reset is not scheduled', () => {
    const cfg = fixtureConfig([
      fixtureEvent({ id: 'inside' }),
      fixtureEvent({
        id: 'crossing',
        template: 'lxp_boost',
        starts_at: '2026-12-30T00:00:00.000Z',
        ends_at: '2027-01-02T00:00:00.000Z',
      }),
    ]);
    expect(withinOneSeason(cfg.events[0], seasons)).toBe(true);
    expect(withinOneSeason(cfg.events[1], seasons)).toBe(false);
    expect(
      scheduledEvents(cfg, at('2026-12-31T00:00:00Z'), seasons).map(
        (e) => e.id,
      ),
    ).toEqual(['inside']);
  });

  it('lists live first (earliest end), then upcoming (earliest start); drops ended and disabled', () => {
    const cfg = fixtureConfig([
      fixtureEvent({
        id: 'later',
        template: 'lxp_boost',
        starts_at: '2027-01-15T00:00:00.000Z',
      }),
      fixtureEvent({ id: 'live_long' }),
      fixtureEvent({ id: 'off', template: 'event_missions', enabled: false }),
      fixtureEvent({
        id: 'live_short',
        template: 'event_missions',
        ends_at: '2027-01-12T00:00:00.000Z',
      }),
      fixtureEvent({
        id: 'over',
        template: 'event_missions',
        starts_at: '2027-01-01T00:00:00.000Z',
        ends_at: '2027-01-05T00:00:00.000Z',
      }),
    ]);
    expect(
      scheduledEvents(cfg, at('2027-01-11T00:00:00Z'), seasons).map(
        (e) => e.id,
      ),
    ).toEqual(['live_short', 'live_long', 'later']);
  });

  it('Discount Engine #5: store offers stay hidden while Event Sets are paused', () => {
    const events = [fixtureEvent({ id: 'set', template: 'store_offer' })];
    const t = at('2027-01-11T00:00:00Z');
    expect(scheduledEvents(fixtureConfig(events), t, seasons)).toEqual([]);
    expect(
      scheduledEvents(fixtureConfig(events, true), t, seasons).map((e) => e.id),
    ).toEqual(['set']);
  });

  it('LXP Boost weekend is 2x only while live', () => {
    const cfg = fixtureConfig([
      fixtureEvent({
        id: 'boost',
        template: 'lxp_boost',
        starts_at: '2027-01-15T00:00:00.000Z',
        ends_at: '2027-01-17T00:00:00.000Z',
      }),
    ]);
    expect(
      boostMultiplierAt(cfg.events, at('2027-01-14T23:00:00Z')),
    ).toBeNull();
    expect(boostMultiplierAt(cfg.events, at('2027-01-16T00:00:00Z'))).toBe(2);
    expect(
      boostMultiplierAt(cfg.events, at('2027-01-17T00:00:00Z')),
    ).toBeNull();
  });

  describe('7-day login calendar', () => {
    const e = fixtureConfig([fixtureEvent({ id: 'c' })]).events[0];

    it('Day 1 = 100 RC, Day 4 = 150 RC, item days carry their item', () => {
      expect(calendarRewards(e).map((d) => [d.day, d.rc, d.item])).toEqual([
        [1, 100, null],
        [2, 0, 'DEC-001'],
        [3, 0, 'DEC-002'],
        [4, 150, null],
        [5, 0, 'DEC-003'],
        [6, 0, 'TTL-001'],
        [7, 0, 'DEC-004'],
      ]);
      expect(calendarReady(e)).toBe(true);
    });

    it('stays closed while an item day is not authored', () => {
      const draft = fixtureConfig([
        fixtureEvent({
          id: 'd',
          calendar: {
            items: {
              day2: 'DEC-001',
              day3: null,
              day5: null,
              day6: null,
              day7: null,
            },
          },
        }),
      ]).events[0];
      expect(calendarReady(draft)).toBe(false);
      expect(claimableDay([], 1, calendarReady(draft))).toBeNull();
    });

    it('Day 1 is the Riyadh day the event starts on', () => {
      // 21:00Z = 00:00 Riyadh the next day
      expect(eventDay('2027-01-09T21:00:00Z', at('2027-01-09T21:00:00Z'))).toBe(
        1,
      );
      expect(eventDay('2027-01-09T21:00:00Z', at('2027-01-10T20:59:59Z'))).toBe(
        1,
      );
      expect(eventDay('2027-01-09T21:00:00Z', at('2027-01-12T09:00:00Z'))).toBe(
        3,
      );
      expect(eventDay('2027-01-09T21:00:00Z', at('2027-01-09T20:00:00Z'))).toBe(
        0,
      );
    });

    it('Day n pays only on event day n; a missed day cannot be claimed later (LIV-02)', () => {
      expect(calendarStates([], 1, true)).toEqual([
        'claimable',
        'locked',
        'locked',
        'locked',
        'locked',
        'locked',
        'locked',
      ]);
      const one = [{ day: 1, dayKey: '2027-01-10' }];
      expect(calendarStates(one, 1, true).slice(0, 3)).toEqual([
        'claimed_today',
        'tomorrow',
        'locked',
      ]);
      expect(claimableDay(one, 1, true)).toBeNull();
      // back on event day 4: days 2 and 3 are gone, Day 4 is today's
      expect(calendarStates(one, 4, true).slice(0, 5)).toEqual([
        'claimed',
        'missed',
        'missed',
        'claimable',
        'locked',
      ]);
      expect(claimableDay(one, 4, true)).toBe(4);
      // after Day 7 nothing pays; before the start nothing is open
      expect(claimableDay(one, 8, true)).toBeNull();
      expect(claimableDay([], 0, true)).toBeNull();
      expect(claimableDay([], 3, false)).toBeNull();
    });
  });

  describe('Event Set price (Discount Engine #11/#18/#19)', () => {
    const items = [
      { code: 'RIM-003', priceRg: 250, owned: false },
      { code: 'EXH-003', priceRg: 400, owned: false },
      { code: 'DEC-005', priceRg: 300, owned: false },
    ];

    it('full set: depth below the list sum, rounded down to 10', () => {
      expect(eventSetPrice(items, 25)).toMatchObject({
        hidden: false,
        kind: 'full',
        was_rg: 950,
        price_rg: 710,
      });
    });

    it('owned items are deducted at their bundle share', () => {
      const p = eventSetPrice(
        items.map((i) => (i.code === 'EXH-003' ? { ...i, owned: true } : i)),
        25,
      );
      // 712.5 - 300 = 412.5, rounded down to 410
      expect(p).toMatchObject({
        hidden: false,
        kind: 'complete',
        was_rg: 550,
        price_rg: 410,
      });
    });

    it('hidden when all but one (or all) are owned', () => {
      const p = eventSetPrice(
        items.map((i, n) => ({ ...i, owned: n > 0 })),
        25,
      );
      expect(p.hidden).toBe(true);
    });
  });
});
