import {
  liveEventPriceChange,
  liveEventsSchema,
  LIVE_EVENTS_DEFAULTS,
} from './live-events.schema';
import {
  fixtureConfig,
  fixtureEvent,
} from '../../live-events/live-events.fixtures';

const parse = (events: Record<string, unknown>[], sets = false) =>
  liveEventsSchema.safeParse({ event_sets_enabled: sets, events });

const emptyCalendar = (day7: string | null = null) => ({
  items: { day2: null, day3: null, day5: null, day6: null, day7 },
});

describe('live_events config key (M24)', () => {
  it('defaults: no events, Event Sets paused (DSC-004)', () => {
    expect(liveEventsSchema.parse({ events: [] })).toEqual(
      LIVE_EVENTS_DEFAULTS,
    );
    expect(LIVE_EVENTS_DEFAULTS.event_sets_enabled).toBe(false);
  });

  it('accepts one event of each template', () => {
    const r = parse(
      [
        fixtureEvent({ id: 'c' }),
        fixtureEvent({ id: 'b', template: 'lxp_boost' }),
        fixtureEvent({ id: 's', template: 'store_offer' }),
        fixtureEvent({ id: 'm', template: 'event_missions' }),
      ],
      true,
    );
    expect(r.success ? [] : r.error.issues).toEqual([]);
  });

  it('rejects a second cultural event live at the same time (Live Events #4)', () => {
    const r = parse([
      fixtureEvent({ id: 'c1' }),
      fixtureEvent({
        id: 'c2',
        starts_at: '2027-01-15T00:00:00.000Z',
        ends_at: '2027-01-25T00:00:00.000Z',
      }),
    ]);
    expect(r.success).toBe(false);
  });

  it('rejects a second LXP Boost weekend live at the same time (#5)', () => {
    expect(
      parse([
        fixtureEvent({ id: 'b1', template: 'lxp_boost' }),
        fixtureEvent({ id: 'b2', template: 'lxp_boost' }),
      ]).success,
    ).toBe(false);
  });

  it('allows back-to-back cultural events and a disabled overlapping one', () => {
    expect(
      parse([
        fixtureEvent({ id: 'c1' }),
        fixtureEvent({
          id: 'c2',
          starts_at: '2027-01-20T00:00:00.000Z',
          ends_at: '2027-01-25T00:00:00.000Z',
        }),
        fixtureEvent({ id: 'c3', enabled: false }),
      ]).success,
    ).toBe(true);
  });

  it('Discount Engine #22: at most 2 Event Sets live', () => {
    const sets = ['a', 'b', 'c'].map((id) =>
      fixtureEvent({ id, template: 'store_offer' }),
    );
    expect(parse(sets.slice(0, 2), true).success).toBe(true);
    expect(parse(sets, true).success).toBe(false);
  });

  it('Day 7 must be a Rare cosmetic; unknown items are rejected', () => {
    const cal = (day7: string) =>
      fixtureEvent({ id: 'c', calendar: emptyCalendar(day7) });
    expect(parse([cal('DEC-004')]).success).toBe(true);
    expect(parse([cal('DEC-001')]).success).toBe(false);
    expect(parse([cal('DEC-999')]).success).toBe(false);
  });

  it('template shape rules', () => {
    // calendar only on cultural
    expect(
      parse([
        fixtureEvent({
          id: 'b',
          template: 'lxp_boost',
          calendar: emptyCalendar(),
        }),
      ]).success,
    ).toBe(false);
    // a store offer needs its set
    expect(
      parse(
        [fixtureEvent({ id: 's', template: 'store_offer', set: null })],
        true,
      ).success,
    ).toBe(false);
    // event missions need missions
    expect(
      parse([
        fixtureEvent({ id: 'm', template: 'event_missions', missions: [] }),
      ]).success,
    ).toBe(false);
    // start before end
    expect(
      parse([
        fixtureEvent({
          id: 'x',
          starts_at: '2027-01-20T00:00:00.000Z',
          ends_at: '2027-01-10T00:00:00.000Z',
        }),
      ]).success,
    ).toBe(false);
    // ids unique
    expect(
      parse([
        fixtureEvent({ id: 'dup' }),
        fixtureEvent({ id: 'dup', template: 'lxp_boost' }),
      ]).success,
    ).toBe(false);
  });

  it('Event Set depth stays 15-35% (Discount Engine #18), default 25', () => {
    const cfg = fixtureConfig(
      [fixtureEvent({ id: 's', template: 'store_offer' })],
      true,
    );
    expect(cfg.events[0].set?.depth_pct).toBe(25);
    const deep = fixtureEvent({
      id: 's',
      template: 'store_offer',
      set: {
        bundle_id: 'BND-001',
        items: ['RIM-003', 'EXH-003'],
        depth_pct: 40,
      },
    });
    expect(parse([deep], true).success).toBe(false);
  });

  it('price approval (Lobby Config #11): Event Sets on, or a live set changed', () => {
    const off = fixtureConfig([
      fixtureEvent({ id: 's', template: 'store_offer' }),
    ]);
    const on = { ...off, event_sets_enabled: true };
    expect(liveEventPriceChange(on, off)).not.toBeNull();
    expect(liveEventPriceChange(on, on)).toBeNull();
    const deeper = fixtureConfig(
      [
        fixtureEvent({
          id: 's',
          template: 'store_offer',
          set: {
            bundle_id: 'BND-001',
            items: ['RIM-003', 'EXH-003', 'DEC-005'],
            depth_pct: 35,
          },
        }),
      ],
      true,
    );
    expect(liveEventPriceChange(deeper, on)).not.toBeNull();
  });
});
