import {
  liveEventsSchema,
  type LiveEventsConfig,
} from '../config/keys/live-events.schema';

/** Test fixtures (unit + e2e). Item ids are real catalog rows used as stand-ins. */
export const FIXTURE_CALENDAR = {
  items: {
    day2: 'DEC-001',
    day3: 'DEC-002',
    day5: 'DEC-003',
    day6: 'TTL-001',
    day7: 'DEC-004', // Rare
  },
};

export const FIXTURE_SET_ITEMS = ['RIM-003', 'EXH-003', 'DEC-005'];

export function fixtureEvent(
  over: Record<string, unknown> & { id: string },
): Record<string, unknown> {
  const template = (over.template as string) ?? 'cultural';
  return {
    template,
    enabled: true,
    name: { en: `Event ${over.id}` },
    theme: 'ramadan',
    starts_at: '2027-01-10T00:00:00.000Z',
    ends_at: '2027-01-20T00:00:00.000Z',
    calendar: template === 'cultural' ? FIXTURE_CALENDAR : null,
    missions:
      template === 'event_missions'
        ? [
            {
              id: 'win_two',
              task: 'SR5',
              mode: 'any',
              match_type: 'cumulative',
              target: 2,
              text: { en: 'Win 2 matches' },
              bpxp: 100,
              item: null,
            },
          ]
        : [],
    set:
      template === 'store_offer'
        ? { bundle_id: 'BND-001', items: FIXTURE_SET_ITEMS }
        : null,
    ...over,
  };
}

export function fixtureConfig(
  events: Record<string, unknown>[],
  eventSetsEnabled = false,
): LiveEventsConfig {
  return liveEventsSchema.parse({
    event_sets_enabled: eventSetsEnabled,
    events,
  });
}
