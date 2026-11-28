import { Types } from 'mongoose';
import { ScoringService } from '@/modules/scoring/scoring.service';
import type { Samples } from '@/modules/scoring/scoring.types';
import { AntiCheatValidationService } from './validation.service';
import { drive } from './testing/samples';
import { RuleId, Verdict } from './rules/types';

const STARTED = new Date('2026-10-19T10:00:00.000Z');

interface FakeSlot {
  samples: Samples;
  hud?: (batch: number) => number;
  observed?: {
    tick: number;
    slot: number;
    px: number;
    pz: number;
    yaw: number;
  }[];
  history?: number[];
  ingestFlags?: string[];
}

function setup(slots: FakeSlot[], progression = true, testSlots: number[] = []) {
  const match = {
    _id: new Types.ObjectId(),
    mode: 'drift_duel',
    progression,
    startedAt: STARTED,
    dayKey: '2026-10-19',
    windows: [],
    config: { scoring_v: 1, physics_v: 1 },
  };
  const users = slots.map(() => new Types.ObjectId().toString());
  const matches = {
    requireMatch: jest.fn().mockResolvedValue(match),
    participants: () =>
      slots.map((s, slot) => ({
        slot,
        userId: users[slot],
        ticketId: `T${slot}`,
        joinTick: 0,
        exit: null,
        lastSeq: null,
        clientSummary: null,
        rejoins: [],
        ingestFlags: (s.ingestFlags ?? []).map((reason) => ({
          reason,
          seq: 0,
          at: STARTED,
        })),
      })),
    recentValidatedPoints: jest.fn(
      async (userId: string) => slots[users.indexOf(userId)].history ?? [],
    ),
    countSharedOnDay: jest.fn().mockResolvedValue(1),
    recordValidation: jest.fn().mockResolvedValue(undefined),
  };
  const telemetry = {
    loadBatches: jest.fn(async (_id: Types.ObjectId, slot: number) => {
      const s = slots[slot];
      const rows: unknown[] = [];
      for (let off = 0, i = 0; off < s.samples.px.length; off += 100, i++) {
        const n = Math.min(100, s.samples.px.length - off);
        rows.push({
          tickStart: off,
          tickCount: n,
          receivedAt: new Date(STARTED.getTime() + (off + n) * 50),
          hud: s.hud ? { points_total: s.hud(i) } : null,
          observed: i === 0 ? (s.observed ?? []) : [],
          samples: Object.fromEntries(
            Object.entries(s.samples).map(([k, v]) => [
              k,
              v.slice(off, off + n),
            ]),
          ),
        });
      }
      return rows;
    }),
    retain: jest.fn().mockResolvedValue(undefined),
  };
  const flags = {
    upsert: jest.fn().mockResolvedValue(undefined),
    closeOpen: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AntiCheatValidationService(
    matches as never,
    telemetry as never,
    new ScoringService(),
    flags as never,
    {
      testIdsIn: jest.fn(
        async () => new Set(testSlots.map((slot) => users[slot])),
      ),
    } as never,
  );
  return { service, matches, telemetry, flags, match };
}

const clean = (z = 0) => drive([{ ticks: 400, kmh: 150, deg: 75 }], { z });

describe('AntiCheatValidationService', () => {
  it('clean Duel: no verdicts, canonical score = raw score, nothing kept past the TTL', async () => {
    const { service, flags, telemetry, matches } = setup([
      { samples: clean(0), hud: (i) => (i + 1) * 400 },
      { samples: clean(5_000) },
    ]);
    const res = await service.validateMatch('m');
    expect(res.matchHeld).toBe(false);
    expect(res.participants.map((p) => p.verdict)).toEqual([
      Verdict.NONE,
      Verdict.NONE,
    ]);
    expect(res.participants[0].score.stats.drift_points).toBe(1600); // 20 s × 4 pts/tick
    expect(res.participants[0].score).toEqual(res.participants[0].rawScore);
    expect(flags.upsert).not.toHaveBeenCalled();
    expect(flags.closeOpen).toHaveBeenCalledTimes(2);
    expect(telemetry.retain).not.toHaveBeenCalled();
    expect(matches.recordValidation).toHaveBeenCalledWith(
      expect.anything(),
      'T0',
      { level: 'none', reasons: [], drift_points: 1600 },
    );
  });

  it('320 km/h on a 280 model → that player void, flagged, evidence retained', async () => {
    const { service, flags, telemetry } = setup([
      { samples: drive([{ ticks: 200, kmh: 320, deg: 20 }]) },
      { samples: clean(5_000) },
    ]);
    const res = await service.validateMatch('m');
    expect(res.participants.map((p) => [p.verdict, p.reasons])).toEqual([
      [Verdict.VOID, [RuleId.MAX_SPEED]],
      [Verdict.NONE, []],
    ]);
    expect(flags.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        slot: 0,
        level: Verdict.VOID,
        reasons: [RuleId.MAX_SPEED],
      }),
    );
    expect(telemetry.retain).toHaveBeenCalledTimes(1);
  });

  it('M26d: a test account case is logged, auto-closed and never held or voided', async () => {
    const { service, flags, telemetry, matches } = setup(
      [
        { samples: drive([{ ticks: 200, kmh: 320, deg: 20 }]) },
        { samples: clean(5_000) },
      ],
      true,
      [0],
    );
    const res = await service.validateMatch('m');
    expect(res.participants.map((p) => p.verdict)).toEqual([
      Verdict.NONE,
      Verdict.NONE,
    ]);
    expect(flags.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ slot: 0, level: Verdict.VOID }),
      'test_account',
    );
    expect(matches.recordValidation).toHaveBeenCalledWith(
      expect.anything(),
      'T0',
      expect.objectContaining({ level: Verdict.NONE }),
    );
    expect(telemetry.retain).not.toHaveBeenCalled();
  });

  it('60 m/s² unflagged deceleration: drift broken in the canonical score + hold', async () => {
    const { service } = setup([
      {
        samples: drive([
          { ticks: 100, kmh: 150, deg: 75 },
          { ticks: 100, kmh: 139.2, deg: 75 },
        ]),
      },
    ]);
    const [p] = (await service.validateMatch('m')).participants;
    expect(p.verdict).toBe(Verdict.HOLD);
    expect(p.impliedCollisionTicks).toEqual([100]);
    expect(p.rawScore.drifts).toHaveLength(1);
    expect(p.score.drifts).toHaveLength(2);
    expect(p.score.stats.drift_points).toBe(p.rawScore.stats.drift_points - 4);
  });

  it('observation divergence holds the whole match (A-8)', async () => {
    const b = clean(5_000);
    const { service } = setup([
      {
        samples: clean(0),
        observed: Array.from({ length: 10 }, (_, k) => ({
          tick: 10 + k * 8,
          slot: 1,
          px: b.px[10 + k * 8] + 2_000,
          pz: b.pz[10 + k * 8],
          yaw: 0,
        })),
      },
      { samples: b },
    ]);
    const res = await service.validateMatch('m');
    expect(res.matchHeld).toBe(true);
    expect(res.participants.map((p) => p.verdict)).toEqual([
      Verdict.HOLD,
      Verdict.HOLD,
    ]);
  });

  it('HUD 2 % off → hold', async () => {
    const { service } = setup([
      { samples: clean(0), hud: (i) => (i === 3 ? 1640 : (i + 1) * 400) },
    ]);
    const [p] = (await service.validateMatch('m')).participants;
    expect([p.verdict, p.reasons]).toEqual([
      Verdict.HOLD,
      [RuleId.HUD_DIVERGENCE],
    ]);
  });

  it('z-score outlier → review only (rewards still paid); custom rooms skip history', async () => {
    const history = Array.from(
      { length: 30 },
      (_, i) => 400 + (i % 2 ? 20 : -20),
    );
    const { service, flags } = setup([{ samples: clean(0), history }]);
    const [p] = (await service.validateMatch('m')).participants;
    expect([p.verdict, p.reasons]).toEqual([Verdict.REVIEW, [RuleId.OUTLIER]]);
    expect(flags.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ level: Verdict.REVIEW }),
    );

    const custom = setup([{ samples: clean(0), history }], false);
    const [q] = (await custom.service.validateMatch('m')).participants;
    expect(q.verdict).toBe(Verdict.NONE);
    expect(custom.matches.recentValidatedPoints).not.toHaveBeenCalled();
  });

  it('cars within 2.5 m break each other’s drifts; ingest flags carry into the verdict', async () => {
    const { service } = setup([
      { samples: clean(0), ingestFlags: ['bad_signature'] },
      { samples: clean(200) },
    ]);
    const res = await service.validateMatch('m');
    expect(res.participants[0].score.stats.drift_points).toBe(0);
    expect(res.participants[1].score.stats.drift_points).toBe(0);
    expect(res.participants.map((p) => p.verdict)).toEqual([
      Verdict.HOLD,
      Verdict.NONE,
    ]);
  });
});
