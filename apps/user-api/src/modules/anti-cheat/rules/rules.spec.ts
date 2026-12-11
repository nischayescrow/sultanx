import { SCORING_CONSTANTS_V1 } from '@/modules/scoring/constants.v1';
import { scoreTimeline } from '@/modules/scoring/drift-scorer';
import { SampleFlag } from '@/modules/scoring/scoring.types';
import { drive, slotData } from '../testing/samples';
import {
  clientDivergenceRule,
  pointsDiverge,
  pointsDivergenceRule,
} from './divergence.rules';
import { impliedContacts, observationRule } from './cross-check.rules';
import { outlierRule, repeatOpponentRule } from './history.rules';
import { ingestRule, physicsRules, timeDilationRule } from './physics.rules';
import { ANTI_CHEAT_V1 as TH } from './thresholds';
import { RuleId, Verdict } from './types';

const verdicts = (findings: { rule: RuleId; verdict: Verdict }[]) =>
  findings.map((f) => [f.rule, f.verdict]);

describe('physics rules (P1 plan §2.5)', () => {
  it('clean drifting at 150 km/h produces no finding', () => {
    const data = slotData(0, drive([{ ticks: 600, kmh: 150, deg: 75 }]));
    const res = physicsRules(data, TH);
    expect(res.findings).toEqual([]);
    expect(res.fl).toEqual(data.timeline.samples.fl);
  });

  it('320 km/h on a 280 model → void; 280.0 km/h is allowed', () => {
    const over = physicsRules(
      slotData(0, drive([{ ticks: 100, kmh: 320, deg: 20 }])),
      TH,
    );
    expect(verdicts(over.findings)).toEqual([[RuleId.MAX_SPEED, Verdict.VOID]]);
    const edge = physicsRules(
      slotData(0, drive([{ ticks: 100, kmh: 280, deg: 20 }])),
      TH,
    );
    expect(edge.findings).toEqual([]);
  });

  it('teleport: position jumps not explained by velocity on > 5 % of ticks → void', () => {
    const s = drive([{ ticks: 400, kmh: 150, deg: 30 }]);
    // Every 10th tick the car blinks 30 m ahead (10 % of ticks).
    let shift = 0;
    for (let i = 0; i < s.px.length; i++) {
      if (i > 0 && i % 10 === 0) shift += 3000;
      s.pz[i] += shift;
    }
    const res = physicsRules(slotData(0, s), TH);
    expect(verdicts(res.findings)).toEqual([[RuleId.POS_VEL, Verdict.VOID]]);

    // A single jump stays inside the 5 % budget; a respawn is never a breach.
    const once = drive([{ ticks: 400, kmh: 150, deg: 30 }]);
    for (let i = 200; i < once.px.length; i++) once.pz[i] += 5000;
    expect(physicsRules(slotData(0, once), TH).findings).toEqual([]);
  });

  it('60 m/s² deceleration with no contact flag → implied collision breaks the drift + hold', () => {
    // 150 km/h → 139.2 km/h in one tick = 3 m/s per 50 ms = 60 m/s².
    const s = drive([
      { ticks: 60, kmh: 150, deg: 75 },
      { ticks: 60, kmh: 139.2, deg: 75 },
    ]);
    const data = slotData(0, s);
    const res = physicsRules(data, TH);
    expect(verdicts(res.findings)).toEqual([
      [RuleId.IMPLIED_COLLISION, Verdict.HOLD],
    ]);
    expect(res.impliedCollisionTicks).toEqual([60]);
    expect(res.fl[60] & SampleFlag.HIT_STATIC).toBeTruthy();

    const raw = scoreTimeline(data.timeline, SCORING_CONSTANTS_V1);
    const fixed = scoreTimeline(
      { tick_start: 0, samples: { ...s, fl: res.fl } },
      SCORING_CONSTANTS_V1,
    );
    expect(raw.drifts).toHaveLength(1);
    expect(
      fixed.drifts.map((d) => [d.start_tick, d.end_tick, d.break]),
    ).toEqual([
      [0, 60, 'collision'],
      [61, 120, 'end'],
    ]);

    // The same drop with a reported contact is a real collision: no hold.
    const flagged = drive([
      { ticks: 60, kmh: 150, deg: 75 },
      { ticks: 1, kmh: 139.2, deg: 75, flags: SampleFlag.HIT_STATIC },
      { ticks: 59, kmh: 139.2, deg: 75 },
    ]);
    expect(physicsRules(slotData(0, flagged), TH).findings).toEqual([]);
  });

  it('BF49 TC-557: a car pinned on a wall (speed reported, no movement) is a collision: no points, no finding', () => {
    // 1 s of drifting, 2 s pinned (150 km/h at 75° reported, position frozen), 1 s free again.
    const s = drive([{ ticks: 80, kmh: 150, deg: 75 }]);
    for (let i = 20; i < 60; i++) {
      s.px[i] = s.px[19];
      s.pz[i] = s.pz[19];
    }
    for (let i = 60; i < 80; i++) {
      s.px[i] -= s.px[59] - s.px[19];
      s.pz[i] -= s.pz[59] - s.pz[19];
    }
    const data = slotData(0, s);
    const res = physicsRules(data, TH);
    expect(res.findings).toEqual([]);
    expect(res.impliedCollisionTicks).toEqual([]);
    expect(res.wedgeTicks).toEqual(
      Array.from({ length: 40 }, (_, k) => 20 + k),
    );
    const raw = scoreTimeline(data.timeline, SCORING_CONSTANTS_V1);
    const fixed = scoreTimeline(
      { tick_start: 0, samples: { ...s, fl: res.fl } },
      SCORING_CONSTANTS_V1,
    );
    expect(raw.stats.drift_points).toBe(320); // 4 s × 80 pts/s, the pin paid
    expect(fixed.stats.drift_points).toBe(160); // the 2 s pin pays nothing
    expect(
      fixed.drifts.map((d) => [d.start_tick, d.end_tick, d.break]),
    ).toEqual([
      [0, 20, 'collision'],
      [60, 80, 'end'],
    ]);

    // Driving on (the ground, kerbs) never counts as pinned.
    const clean = physicsRules(
      slotData(0, drive([{ ticks: 200, kmh: 45, deg: 30 }])),
      TH,
    );
    expect(clean.wedgeTicks).toEqual([]);
    // Below 40 km/h the speed break applies already.
    const slow = drive([{ ticks: 40, kmh: 35, deg: 75 }]);
    for (let i = 1; i < 40; i++) {
      slow.px[i] = slow.px[0];
      slow.pz[i] = slow.pz[0];
    }
    expect(physicsRules(slotData(0, slow), TH).wedgeTicks).toEqual([]);
  });

  it('acceleration above 15 m/s² without contact → void', () => {
    // +16 km/h in one tick = 4.44 m/s per 50 ms ≈ 89 m/s².
    const s = drive([
      { ticks: 20, kmh: 100, deg: 20 },
      { ticks: 20, kmh: 116, deg: 20 },
    ]);
    expect(verdicts(physicsRules(slotData(0, s), TH).findings)).toEqual([
      [RuleId.MAX_ACCEL, Verdict.VOID],
    ]);
  });

  it('time dilation: a batch arriving before its ticks could exist → void', () => {
    const started = new Date('2026-10-19T10:00:00.000Z');
    const data = slotData(0, drive([{ ticks: 200, kmh: 150, deg: 75 }]), {
      startedAt: started,
    });
    expect(timeDilationRule(data, started, TH)).toEqual([]);
    data.batches[1].receivedAt = new Date(started.getTime() + 7_000); // limit 140 + 40
    expect(verdicts(timeDilationRule(data, started, TH))).toEqual([
      [RuleId.TIME_DILATION, Verdict.VOID],
    ]);
  });

  it('ingest flags: clock tampering voids, integrity problems hold', () => {
    expect(verdicts(ingestRule(['time_dilation']))).toEqual([
      [RuleId.INGEST, Verdict.VOID],
    ]);
    expect(
      ingestRule(['bad_signature', 'bad_signature', 'tick_discontinuity']).map(
        (f) => [f.verdict, f.detail],
      ),
    ).toEqual([
      [Verdict.HOLD, 'bad_signature ×2'],
      [Verdict.REVIEW, 'tick_discontinuity ×1'],
    ]);
  });
});

describe('divergence rules', () => {
  it('client spd/slip off on more than 5 % of ticks → hold', () => {
    const s = drive([{ ticks: 100, kmh: 150, deg: 75 }]);
    for (let i = 0; i < 5; i++) s.spd[i] += 31;
    expect(clientDivergenceRule(slotData(0, s), TH)).toEqual([]);
    s.slip[50] += 31;
    expect(verdicts(clientDivergenceRule(slotData(0, s), TH))).toEqual([
      [RuleId.CLIENT_DIVERGENCE, Verdict.HOLD],
    ]);
  });

  it('HUD or summary more than 2 % off → hold', () => {
    expect(pointsDiverge(1020, 1000, 0.02)).toBe(false);
    expect(pointsDiverge(1021, 1000, 0.02)).toBe(true);
    expect(pointsDiverge(979, 1000, 0.02)).toBe(true);
    expect(pointsDiverge(1, 0, 0.02)).toBe(true);

    const s = drive([{ ticks: 200, kmh: 150, deg: 75 }]); // 4 pts per tick
    const ok = slotData(0, s, {
      hud: (i) => (i + 1) * 400,
      clientSummary: summary(800),
    });
    expect(pointsDivergenceRule(ok, [400, 800], 800, TH)).toEqual([]);

    const hud = slotData(0, s, { hud: (i) => (i === 1 ? 817 : 400) });
    expect(verdicts(pointsDivergenceRule(hud, [400, 800], 800, TH))).toEqual([
      [RuleId.HUD_DIVERGENCE, Verdict.HOLD],
    ]);
    const sum = slotData(0, s, { clientSummary: summary(900) });
    expect(verdicts(pointsDivergenceRule(sum, [400, 800], 800, TH))).toEqual([
      [RuleId.SUMMARY_DIVERGENCE, Verdict.HOLD],
    ]);
  });
});

describe('cross-check rules', () => {
  const lane = (z: number) =>
    drive([{ ticks: 200, kmh: 100, deg: 20 }], { x: 0, z });

  it('observation divergence (> 8 m on > 10 % at the best lag) → hold both slots', () => {
    const b = lane(10_000);
    const honest = (lagTicks: number, offsetCm = 0) =>
      Array.from({ length: 20 }, (_, k) => {
        const tick = 20 + k * 8;
        return {
          tick,
          slot: 1,
          px: b.px[tick - lagTicks] + offsetCm,
          pz: b.pz[tick - lagTicks],
          yaw: 0,
        };
      });

    const lagged = [
      slotData(0, lane(0), { observed: honest(6) }), // 300 ms network lag
      slotData(1, b),
    ];
    expect(observationRule(lagged, TH).size).toBe(0);

    const off = [
      slotData(0, lane(0), { observed: honest(0, 1000) }),
      slotData(1, b),
    ];
    const res = observationRule(off, TH);
    expect([...res.keys()].sort()).toEqual([0, 1]);
    expect(verdicts(res.get(1)!)).toEqual([
      [RuleId.OBSERVATION_DIVERGENCE, Verdict.HOLD],
    ]);
  });

  it('two cars within 2.5 m get HIT_CAR on the same ticks', () => {
    const a = slotData(0, lane(0));
    const b = slotData(1, lane(200));
    const far = slotData(2, lane(400));
    const fl = new Map(
      [a, b, far].map((d) => [d.slot, [...d.timeline.samples.fl]]),
    );
    const added = impliedContacts([a, b, far], fl, TH);
    expect(added).toBe(200 + 200); // a–b and b–far are 2 m apart; a–far 4 m
    expect(fl.get(0)!.every((f) => f & SampleFlag.HIT_CAR)).toBe(true);
    expect(fl.get(2)!.every((f) => f & SampleFlag.HIT_CAR)).toBe(true);
  });
});

describe('history rules', () => {
  const history = Array.from(
    { length: 20 },
    (_, i) => 5000 + (i % 2 ? 100 : -100),
  );

  it('z-score above 4 vs own last matches → review only', () => {
    expect(outlierRule(5300, history, TH)).toEqual([]);
    expect(verdicts(outlierRule(6000, history, TH))).toEqual([
      [RuleId.OUTLIER, Verdict.REVIEW],
    ]);
    expect(outlierRule(1000, history, TH)).toEqual([]); // low side ignored
    expect(outlierRule(9000, history.slice(0, 9), TH)).toEqual([]); // < 10 matches
  });

  it('more than 6 matches vs one opponent in a day → review', () => {
    expect(repeatOpponentRule([{ opponent: 'b', matches: 6 }], TH)).toEqual([]);
    expect(
      verdicts(repeatOpponentRule([{ opponent: 'b', matches: 7 }], TH)),
    ).toEqual([[RuleId.REPEAT_OPPONENT, Verdict.REVIEW]]);
  });
});

function summary(points: number) {
  return {
    drift_points: points,
    longest_drift_ms: 0,
    peak_drift_speed_dkmh: 0,
    best_single_drift: 0,
  };
}
