import { Types } from 'mongoose';
import { SampleFlag } from '@/modules/scoring/scoring.types';
import { buildTrack, expired, observedTrack, refusal } from './replay.rules';
import { ReplayService } from './replay.service';

const samples = (n: number, x0: number) => ({
  px: Array.from({ length: n }, (_, i) => x0 + i),
  py: Array(n).fill(5),
  pz: Array(n).fill(0),
  vx: Array(n).fill(0),
  vy: Array(n).fill(0),
  vz: Array(n).fill(0),
  yaw: Array(n).fill(9000),
  spd: Array(n).fill(800),
  slip: Array(n).fill(300),
  fl: Array(n).fill(0),
  thr: Array(n).fill(100),
  brk: Array(n).fill(0),
  str: Array(n).fill(0),
  hb: Array(n).fill(0),
});

describe('replay rules (Replay #1–5)', () => {
  it('refusal: Duel / Elimination settled only; held, voided, Training, Club refused; a left match keeps its replay (#3, GDD 2026-11-05)', () => {
    expect(refusal('drift_duel', 'settled')).toBeNull();
    expect(refusal('elimination', 'settled')).toBeNull();
    expect(refusal('training', 'settled')).toBe('mode');
    expect(refusal('drift_club', 'settled')).toBe('mode');
    expect(refusal('drift_duel', 'held')).toBe('held');
    expect(refusal('drift_duel', 'voided')).toBe('not_counted');
    expect(refusal('drift_duel', 'settling')).toBe('not_ready');
    expect(refusal('drift_duel', null)).toBe('not_ready');
  });

  it('expired: 30 days after the end (or the start when the end is unknown); a match with neither is kept (#2)', () => {
    const day = 24 * 60 * 60 * 1000;
    const end = new Date(100 * day);
    expect(expired(end, null, new Date(130 * day))).toBe(false);
    expect(expired(end, null, new Date(130 * day + 1))).toBe(true);
    expect(expired(null, new Date(90 * day), new Date(121 * day))).toBe(true);
    expect(expired(end, new Date(90 * day), new Date(121 * day))).toBe(false); // the end wins
    expect(expired(null, null, new Date(999 * day))).toBe(false);
  });

  it('buildTrack: batches in tick order, one value per tick; a gap holds the last sample, flagged inactive (#5)', () => {
    const out = buildTrack([
      { tickStart: 110, tickCount: 3, samples: samples(3, 200) },
      { tickStart: 100, tickCount: 5, samples: samples(5, 100) },
    ])!;
    expect(out.t0).toBe(100);
    expect(out.track.px).toEqual([
      100, 101, 102, 103, 104, 104, 104, 104, 104, 104, 200, 201, 202,
    ]);
    expect(out.track.fl[5] & SampleFlag.INACTIVE).toBe(SampleFlag.INACTIVE);
    expect(out.track.fl[10]).toBe(0);
    expect(Object.keys(out.track).sort()).toEqual(
      [
        'fl',
        'pz',
        'px',
        'py',
        'slip',
        'spd',
        'yaw',
        'vx',
        'vy',
        'vz',
        'thr',
        'brk',
        'str',
        'hb',
      ].sort(),
    );
    expect(buildTrack([])).toBeNull();
  });

  it("observedTrack: a bot slot from other clients' views, first observer per tick, tick order", () => {
    const b = (obs: { tick: number; slot: number; px: number }[]) => ({
      tickStart: 0,
      tickCount: 1,
      samples: samples(1, 0),
      observed: obs.map((o) => ({ ...o, pz: 1, yaw: 2 })),
    });
    const t = observedTrack(
      [
        b([
          { tick: 20, slot: 3, px: 9 },
          { tick: 10, slot: 3, px: 5 },
        ]),
        b([
          { tick: 10, slot: 3, px: 7 },
          { tick: 10, slot: 2, px: 1 },
        ]),
      ],
      3,
    )!;
    expect(t).toEqual({ tick: [10, 20], px: [5, 9], pz: [1, 1], yaw: [2, 2] });
    expect(observedTrack([b([])], 3)).toBeNull();
  });
});

describe('ReplayService (owner only, last 50, gone)', () => {
  const me = new Types.ObjectId().toHexString();
  const other = new Types.ObjectId().toHexString();
  const matchId = new Types.ObjectId().toHexString();
  const match = (over: Record<string, unknown> = {}) => ({
    _id: matchId,
    mode: 'drift_duel',
    roomKind: 'auto',
    startedAt: new Date(1_000),
    roster: [
      { slot: 1, player_id: '2222222222', display_name: 'Kafu' },
      { slot: 0, player_id: '1111111111', display_name: 'Habeeb' },
    ],
    participants: [
      {
        slot: 0,
        userId: me,
        exit: 'finished',
        carInstanceId: 'CAR-002',
        settlement: { state: 'settled', position: 1 },
        validation: { drift_points: 900 },
      },
      {
        slot: 1,
        userId: other,
        exit: 'finished',
        carInstanceId: null,
        settlement: { state: 'settled', position: 2 },
        validation: null,
      },
    ],
    ...over,
  });
  const setup = (
    m: unknown,
    rows: string[],
    batches: Record<number, unknown[]>,
    now = new Date(2_000),
  ) => {
    const svc = new ReplayService(
      { findById: jest.fn(async () => m) } as any,
      {
        findForSlot: jest.fn(
          async (_id: unknown, slot: number) => batches[slot] ?? [],
        ),
      } as any,
      {
        findProfileRows: jest.fn(async () =>
          rows.map((matchId) => ({ matchId })),
        ),
      } as any,
      { findByCode: jest.fn(async () => ({ _id: 'gm' })) } as any,
      { now: () => now } as any,
    );
    return svc;
  };

  it("returns every car's track, own car marked; bots with no data stay without a track", async () => {
    const svc = setup(match(), [matchId], {
      0: [{ tickStart: 40, tickCount: 4, samples: samples(4, 0) }],
      1: [{ tickStart: 41, tickCount: 6, samples: samples(6, 50) }],
    });
    const v = await svc.replay(me, matchId);
    expect(v).toMatchObject({
      state: 'ok',
      tick_hz: 20,
      ticks: 47,
      friendly: false,
      started_at: 1000,
    });
    expect(v.cars.map((c) => [c.slot, c.me, c.bot, c.t0, c.position])).toEqual([
      [0, true, false, 40, 1],
      [1, false, false, 41, 2],
    ]);
    expect(v.cars[0]).toMatchObject({
      username: 'Habeeb',
      car_id: 'CAR-002',
      drift_pts: 900,
    });
  });

  it("a bot's points and place come from the caller's settled standings", async () => {
    const m = match({
      roster: [
        { slot: 0, player_id: '1111111111', display_name: 'Habeeb' },
        { slot: 1, player_id: '9999999999', display_name: 'Player#81' },
      ],
    });
    m.participants = [
      {
        ...m.participants[0],
        settlement: {
          state: 'settled',
          position: 2,
          result: {
            standings: [
              { slot: 0, drift_points: 167, position: 2 },
              { slot: 1, drift_points: 2693, position: 1 },
            ],
          },
        } as any,
      },
    ];
    const svc = setup(m, [matchId], {
      0: [
        {
          tickStart: 0,
          tickCount: 2,
          samples: samples(2, 0),
          observed: [{ tick: 0, slot: 1, px: 10, pz: 20, yaw: 300 }],
        },
      ],
    });
    const v = await svc.replay(me, matchId);
    expect(v.cars.map((c) => [c.slot, c.bot, c.drift_pts, c.position])).toEqual(
      [
        [0, false, 167, 2],
        [1, true, 2693, 1],
      ],
    );
    expect(v.cars[1].observed).toEqual({
      tick: [0],
      px: [10],
      pz: [20],
      yaw: [300],
    });
  });

  it('a left match keeps its replay; 30 days after the end it is gone (#2, #3)', async () => {
    const left = match();
    (left.participants[0] as any).exit = 'quit';
    const svc = setup(left, [matchId], {
      0: [{ tickStart: 0, tickCount: 3, samples: samples(3, 0) }],
    });
    expect((await svc.replay(me, matchId)).state).toBe('ok');

    const day = 24 * 60 * 60 * 1000;
    const ended = match({
      startedAt: new Date(day),
      endedAt: new Date(2 * day),
    });
    const batches = {
      0: [{ tickStart: 0, tickCount: 3, samples: samples(3, 0) }],
    };
    expect(
      (
        await setup(ended, [matchId], batches, new Date(32 * day)).replay(
          me,
          matchId,
        )
      ).state,
    ).toBe('ok');
    expect(
      await setup(ended, [matchId], batches, new Date(32 * day + 1)).replay(
        me,
        matchId,
      ),
    ).toMatchObject({ state: 'gone', cars: [], ticks: 0 });
  });

  it('a non-participant gets 404; a held match 409; not in the last 50 or expired telemetry → gone', async () => {
    const svc = setup(match(), [matchId], {});
    await expect(
      svc.replay(new Types.ObjectId().toHexString(), matchId),
    ).rejects.toMatchObject({ status: 404 });
    await expect(svc.replay(me, 'nope')).rejects.toMatchObject({ status: 404 });
    expect((await svc.replay(me, matchId)).state).toBe('gone'); // no batches left (30-day TTL)

    const old = setup(match(), [], {
      0: [{ tickStart: 0, tickCount: 1, samples: samples(1, 0) }],
    });
    expect(await old.replay(me, matchId)).toMatchObject({
      state: 'gone',
      cars: [],
      ticks: 0,
    });

    const held = match();
    (held.participants[0] as any).settlement = { state: 'held', position: 1 };
    await expect(
      setup(held, [matchId], {}).replay(me, matchId),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'REPLAY_NOT_AVAILABLE',
        reason: 'held',
      }),
    });
  });
});
