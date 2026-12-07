import { ConflictException } from '@nestjs/common';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '../config/testing/in-memory-config.repos';
import { seasonBoundaryIssue } from './live-events.rules';
import { fixtureConfig, fixtureEvent } from './live-events.fixtures';
import {
  LIVE_EVENT_SEASON_BOUNDARY,
  LiveEventsService,
} from './live-events.service';

/** M26 (Maulik §65 M7): the server refuses events that cross a season reset. */
const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
const inside = fixtureEvent({ id: 'inside' });
const crossing = fixtureEvent({
  id: 'crossing',
  template: 'lxp_boost',
  starts_at: '2027-01-30T00:00:00.000Z',
  ends_at: '2027-02-02T00:00:00.000Z',
});

describe('seasonBoundaryIssue (Live Events #1)', () => {
  it('refuses a new event that crosses a reset, with the Riyadh boundary instant', () => {
    expect(
      seasonBoundaryIssue(
        fixtureConfig([inside, crossing]),
        fixtureConfig([inside]),
        seasons,
      ),
    ).toMatchObject({
      event_id: 'crossing',
      // Season 2 starts 2027-02-01 00:00 Riyadh (BF19).
      boundary: '2027-01-31T21:00:00.000Z',
    });
  });

  it('refuses moving an event across a reset; untouched events are not re-checked', () => {
    // inside is 10–20 Jan (S1); ending 5 Feb crosses the Feb 1 reset.
    const moved = { ...inside, ends_at: '2027-02-05T00:00:00.000Z' };
    expect(
      seasonBoundaryIssue(
        fixtureConfig([moved]),
        fixtureConfig([inside]),
        seasons,
      ),
    ).toMatchObject({
      event_id: 'inside',
      boundary: '2027-01-31T21:00:00.000Z',
    });
    expect(
      seasonBoundaryIssue(
        fixtureConfig([crossing, inside]),
        fixtureConfig([crossing]),
        seasons,
      ),
    ).toBeNull();
  });

  it('a window that begins before season 1 and ends inside it crosses the first start', () => {
    const early = fixtureEvent({
      id: 'early',
      template: 'lxp_boost',
      starts_at: '2026-12-28T00:00:00.000Z',
      ends_at: '2027-01-02T00:00:00.000Z',
    });
    expect(
      seasonBoundaryIssue(fixtureConfig([early]), fixtureConfig([]), seasons),
    ).toMatchObject({ boundary: '2026-12-31T21:00:00.000Z' });
  });
});

describe('LiveEventsService live_events guard', () => {
  it('draft and validate get 409 LIVE_EVENT_SEASON_BOUNDARY; nothing is stored', async () => {
    const redis = fakeRedis();
    const entries = new InMemoryConfigEntries();
    const config = new RemoteConfigService(
      entries as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
      new ClockService(),
    );
    await config.onModuleInit();
    const service = new LiveEventsService(
      config,
      new ClockService(),
      ...(Array.from({ length: 9 }, () => ({})) as never[]),
    );
    service.onModuleInit();

    const payload = fixtureConfig([crossing]);
    let caught: unknown;
    try {
      await config.createDraft('live_events', payload);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toMatchObject({
      code: LIVE_EVENT_SEASON_BOUNDARY,
      boundary: '2027-01-31T21:00:00.000Z',
    });
    await expect(config.check('live_events', payload)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(
      config.check('live_events', fixtureConfig([inside])),
    ).resolves.toBeDefined();
  });
});
