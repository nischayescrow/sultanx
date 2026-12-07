import { readFileSync } from 'fs';
import { join } from 'path';
import { SCORING_CONSTANTS_V1 } from './constants.v1';
import {
  assembleTimeline,
  assertScoringConstants,
  scoreTimeline,
} from './drift-scorer';
import { buildGoldenVector, Segment } from './golden/golden-builder';
import { ScoringService } from './scoring.service';
import { SampleFlag, ScoringConstants, Timeline } from './scoring.types';

const C = SCORING_CONSTANTS_V1;

function timeline(
  segments: Segment[],
  yawCdeg = 4500,
  tickOffset = 0,
): Timeline {
  const vector = buildGoldenVector({
    name: 't',
    description: 't',
    yawCdeg,
    batchTicks: 100,
    segments,
  });
  return assembleTimeline(
    vector.batches.map((b) => ({
      ...b,
      tick_start: b.tick_start + tickOffset,
    })),
  );
}

describe('canonical drift scorer (Drift_Scoring_System_Final, Handoff #8)', () => {
  it('reproduces §7: 75°, 150 km/h, 3 s = 240 points', () => {
    const res = scoreTimeline(
      timeline([
        { ticks: 20, kmh: 150, deg: 0 },
        { ticks: 60, kmh: 150, deg: 75 },
        { ticks: 20, kmh: 150, deg: 0 },
      ]),
      C,
    );
    expect(res.total_q).toBe(960);
    expect(res.stats.drift_points).toBe(240);
    expect(res.drifts).toEqual([
      {
        start_tick: 20,
        end_tick: 80,
        points_q: 960,
        peak_dkmh: 1500,
        break: 'angle',
      },
    ]);
    expect(res.stats.longest_drift_ms).toBe(3000);
    expect(res.stats.best_single_drift).toBe(240);
  });

  it('caps at 125 pts/s: Duel ≤ 15,000 and Elimination ≤ 37,500 (Handoff D1)', () => {
    const duel = scoreTimeline(
      timeline([{ ticks: 2400, kmh: 210, deg: 90 }]),
      C,
    );
    expect(duel.stats.drift_points).toBe(15000);
    const elim = scoreTimeline(
      timeline([{ ticks: 6000, kmh: 260, deg: 95 }]),
      C,
    );
    expect(elim.stats.drift_points).toBe(37500);
    expect(
      Math.max(
        ...elim.drifts.map((d) => d.points_q / (d.end_tick - d.start_tick)),
      ),
    ).toBe(25);
  });

  it('splits window points per tick but keeps whole-drift stats (Elimination windows)', () => {
    // Drift from tick 2380 to 2420 crosses the 2:00 cut at tick 2400.
    const res = scoreTimeline(
      timeline(
        [
          { ticks: 10, kmh: 150, deg: 0 },
          { ticks: 40, kmh: 150, deg: 75 },
          { ticks: 10, kmh: 150, deg: 0 },
        ],
        4500,
        2370,
      ),
      C,
      [
        { window: 1, start_tick: 0, end_tick: 2400 },
        { window: 2, start_tick: 2400, end_tick: 3600 },
      ],
    );
    expect(res.windows).toEqual([
      { window: 1, points_q: 320, points: 80 },
      { window: 2, points_q: 320, points: 80 },
    ]);
    expect(res.stats.best_single_drift).toBe(160);
    expect(res.drifts[0].start_tick).toBe(2380);
  });

  it('ignores client-reported speed and slip', () => {
    const tl = timeline([{ ticks: 40, kmh: 100, deg: 30 }]);
    const honest = scoreTimeline(tl, C);
    tl.samples.spd.fill(3000);
    tl.samples.slip.fill(900);
    expect(scoreTimeline(tl, C)).toEqual(honest);
  });

  it('is deterministic', () => {
    const tl = timeline([
      { ticks: 33, kmh: 123.4, deg: 67.8 },
      { ticks: 1, kmh: 123.4, deg: 67.8, flags: SampleFlag.HIT_CAR },
      { ticks: 47, kmh: 201.2, deg: 101.5 },
    ]);
    const a = JSON.stringify(scoreTimeline(tl, C));
    const b = JSON.stringify(scoreTimeline(structuredClone(tl), C));
    expect(a).toBe(b);
  });

  it('counts active (non-idle) time separately from drift time', () => {
    const res = scoreTimeline(
      timeline([
        { ticks: 20, kmh: 0, deg: 0, throttle: 0 },
        { ticks: 20, kmh: 3, deg: 0, throttle: 0 },
        { ticks: 20, kmh: 0, deg: 0, throttle: 100 },
        { ticks: 20, kmh: 150, deg: 85 },
        { ticks: 20, kmh: 150, deg: 85, flags: SampleFlag.INACTIVE },
      ]),
      C,
    );
    expect(res.stats.active_ms).toBe(2000);
    expect(res.stats.drift_ms).toBe(1000);
  });

  it('honours an upper slip break when configured (gap G-04)', () => {
    const withUpper: ScoringConstants = { ...C, break_above_slip_ddeg: 1500 };
    const tl = timeline([{ ticks: 20, kmh: 150, deg: 179 }]);
    // 1 s × 40 pts/s × 1.0 (>120°) = 40.
    expect(scoreTimeline(tl, C).stats.drift_points).toBe(40);
    expect(scoreTimeline(tl, withUpper).stats.drift_points).toBe(0);
  });
});

describe('assembleTimeline', () => {
  const vector = buildGoldenVector({
    name: 't',
    description: 't',
    yawCdeg: 0,
    batchTicks: 20,
    segments: [{ ticks: 60, kmh: 150, deg: 75 }],
  });

  it('fills missing ticks as inactive, which breaks the drift', () => {
    const [b0, , b2] = vector.batches;
    const res = scoreTimeline(assembleTimeline([b2, b0]), C);
    expect(res.ticks).toBe(60);
    expect(res.drifts.map((d) => [d.start_tick, d.end_tick, d.break])).toEqual([
      [0, 20, 'inactive'],
      [40, 60, 'end'],
    ]);
    expect(res.stats.active_ms).toBe(2000);
  });

  it('rejects overlapping batches and wrong array lengths', () => {
    const [b0] = vector.batches;
    expect(() => assembleTimeline([b0, { ...b0, tick_start: 10 }])).toThrow(
      /Overlapping/,
    );
    expect(() =>
      assembleTimeline([{ ...b0, samples: { ...b0.samples, yaw: [0] } }]),
    ).toThrow(/samples.yaw/);
  });
});

describe('scoring constants v1', () => {
  it('equals the shared contract file used by Unity', () => {
    const file = JSON.parse(
      readFileSync(
        join(__dirname, '../../../contract/scoring.v1.json'),
        'utf8',
      ),
    );
    expect(file).toEqual(SCORING_CONSTANTS_V1);
  });

  it('validates band shape and integer quarter-points', () => {
    expect(() => assertScoringConstants(C)).not.toThrow();
    expect(() => assertScoringConstants({ ...C, tick_hz: 30 })).toThrow();
    expect(() =>
      assertScoringConstants({
        ...C,
        speed_points: [
          { lo: 0, hi: 399, value: 0 },
          { lo: 401, hi: null, value: 20 },
        ],
      }),
    ).toThrow(/contiguous/);
    expect(() =>
      assertScoringConstants({
        ...C,
        speed_points: [
          { lo: 0, hi: 399, value: 0 },
          { lo: 400, hi: null, value: 25 },
        ],
      }),
    ).toThrow(/multiples of 10/);
  });

  it('is served by ScoringService by version', () => {
    const service = new ScoringService();
    expect(service.latestVersion()).toBe(1);
    expect(service.constantsFor(1)).toBe(SCORING_CONSTANTS_V1);
    expect(() => service.constantsFor(2)).toThrow();
  });
});
