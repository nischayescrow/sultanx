import { ClockService } from '../clock/clock.service';
import {
  AdminLiveCountsService,
  LIVE_COUNTS_TTL_MS,
  liveCountsOf,
} from './admin-live-counts.service';

const NOW = new Date('2027-01-08T18:00:00Z');

describe('BF34a #1 · live counts (ADM-03c / ADM-08b)', () => {
  it('groups the rows per mode and sums the totals', () => {
    const c = liveCountsOf(NOW, {
      queued: [
        { _id: 'drift_duel', n: 7 },
        { _id: 'elimination', n: 3 },
      ],
      matches: [
        { _id: { mode: 'drift_duel', status: 'live' }, n: 4 },
        { _id: { mode: 'drift_duel', status: 'open' }, n: 1 },
        { _id: { mode: 'elimination', status: 'live' }, n: 2 },
        { _id: { mode: 'drift_club', status: 'live' }, n: 5 },
        { _id: { mode: 'training', status: 'live' }, n: 9 },
      ],
      rooms: [
        { _id: { mode: 'elimination', state: 'waiting' }, n: 2 },
        { _id: { mode: 'elimination', state: 'starting' }, n: 1 },
        { _id: { mode: 'elimination', state: 'live' }, n: 1 },
        { _id: { mode: 'drift_club', state: 'live' }, n: 3 },
      ],
      activeSessions: 120,
    });
    const elim = c.modes.find((m) => m.mode === 'elimination');
    expect(elim).toEqual({
      mode: 'elimination',
      in_queue: 3,
      matches_forming: 0,
      matches_running: 2,
      custom_rooms_not_started: 2,
      custom_rooms_running: 2,
    });
    expect(c.modes.map((m) => m.mode)).toEqual([
      'drift_duel',
      'elimination',
      'drift_club',
      'training',
    ]);
    expect(c.totals).toEqual({
      active_sessions: 120,
      in_queue: 10,
      matches_running: 20,
      open_custom_rooms: 7,
    });
    expect(c).toMatchObject({ at: NOW.toISOString(), ttl_s: 15 });
  });

  it('serves one snapshot per 15 s; parallel calls share one read', async () => {
    let now = NOW;
    const clock = { now: () => now } as unknown as ClockService;
    const agg = (rows: unknown[]) => ({
      aggregate: jest.fn(() => ({ exec: () => Promise.resolve(rows) })),
    });
    const queue = agg([{ _id: 'drift_duel', n: 1 }]);
    const matches = agg([]);
    const rooms = agg([]);
    const sessions = {
      countDocuments: jest.fn(() => ({ exec: () => Promise.resolve(4) })),
    };
    const service = new AdminLiveCountsService(
      clock,
      queue as never,
      matches as never,
      rooms as never,
      sessions as never,
    );
    const [a, b] = await Promise.all([service.counts(), service.counts()]);
    expect(a).toEqual(b);
    expect(queue.aggregate).toHaveBeenCalledTimes(1);
    expect(a.data.totals).toMatchObject({ in_queue: 1, active_sessions: 4 });

    now = new Date(NOW.getTime() + LIVE_COUNTS_TTL_MS - 1);
    await service.counts();
    expect(queue.aggregate).toHaveBeenCalledTimes(1);

    now = new Date(NOW.getTime() + LIVE_COUNTS_TTL_MS + 1);
    await service.counts();
    expect(queue.aggregate).toHaveBeenCalledTimes(2);
  });

  it('active sessions: falls back to a plain count when the index hint fails', async () => {
    const clock = { now: () => NOW } as unknown as ClockService;
    const agg = { aggregate: () => ({ exec: () => Promise.resolve([]) }) };
    const sessions = {
      countDocuments: jest
        .fn()
        .mockReturnValueOnce({
          exec: () => Promise.reject(new Error('bad hint')),
        })
        .mockReturnValueOnce({ exec: () => Promise.resolve(2) }),
    };
    const service = new AdminLiveCountsService(
      clock,
      agg as never,
      agg as never,
      agg as never,
      sessions as never,
    );
    const { data } = await service.counts();
    expect(data.totals.active_sessions).toBe(2);
    expect(sessions.countDocuments).toHaveBeenCalledTimes(2);
  });
});
