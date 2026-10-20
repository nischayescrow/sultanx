/**
 * Anti-cheat validation against the development Mongo (P1 T15): telemetry
 * sent over HTTP, then `validateMatch` on the real repositories — verdicts,
 * flag rows, retained evidence, the stored validation used as the outlier
 * baseline, and the repeat-opponent count. Auth/config/Redis stubbed.
 */
import { RedisService } from '../src/modules/redis/redis.service';
import { ScoringService } from '../src/modules/scoring/scoring.service';
import { TelemetryController } from '../src/modules/telemetry/telemetry.controller';
import { TelemetryService } from '../src/modules/telemetry/telemetry.service';
import { MatchTelemetryRepository } from '../src/modules/telemetry/repositories/match-telemetry.repository';
import {
  MatchTelemetry,
  MatchTelemetrySchema,
} from '../src/modules/telemetry/schemas/match-telemetry.schema';
import { AntiCheatValidationService } from '../src/modules/anti-cheat/validation.service';
import { AntiCheatFlagRepository } from '../src/modules/anti-cheat/repositories/anti-cheat-flag.repository';
import {
  AntiCheatFlag,
  AntiCheatFlagSchema,
} from '../src/modules/anti-cheat/schemas/anti-cheat-flag.schema';
import type { E2eTicket, MatchE2eApp } from './utils/match-e2e-app';
import {
  createMatchE2eApp,
  matchClient,
  newFusionSession,
} from './utils/match-e2e-app';
import { batches, drive } from './utils/telemetry-fixture.builder';

const T0 = new Date('2026-10-19T14:00:00.000Z');
const SEC = 1000;

describe('Anti-cheat validation (e2e)', () => {
  let h: MatchE2eApp;
  let client: ReturnType<typeof matchClient>;
  let validation: AntiCheatValidationService;

  beforeAll(async () => {
    h = await createMatchE2eApp({
      controllers: [TelemetryController],
      providers: [
        TelemetryService,
        MatchTelemetryRepository,
        ScoringService,
        AntiCheatValidationService,
        AntiCheatFlagRepository,
        {
          provide: RedisService,
          useValue: { checkRateLimit: async () => true },
        },
      ],
      models: [
        { name: MatchTelemetry.name, schema: MatchTelemetrySchema },
        { name: AntiCheatFlag.name, schema: AntiCheatFlagSchema },
      ],
    });
    client = matchClient(h);
    validation = h.app.get(AntiCheatValidationService);
  });

  afterAll(async () => {
    await h?.close();
  });

  const at = (ms: number) => {
    h.clock.value = new Date(T0.getTime() + ms);
  };

  type Player = {
    user: string;
    samples: ReturnType<typeof drive>;
    /** Honest client display: points per 100-tick batch and the total. */
    perBatch: number;
  };

  /** Duel A vs B starting at `offset`; both stream honest HUD values and finish. */
  async function playDuel(
    offsetMs: number,
    A: Player,
    B: Player,
  ): Promise<E2eTicket> {
    at(offsetMs);
    const fusion = newFusionSession();
    const ta = await client.ticket(A.user, { fusion_session: fusion });
    const tb = await client.ticket(B.user, { fusion_session: fusion });
    expect((await client.start(A.user, ta)).body.data.status).toBe('live');
    at(offsetMs + 25 * SEC);
    const tickets = [ta, tb];
    for (const [k, p] of [A, B].entries()) {
      const chain = batches(tickets[k], p.samples, {
        extra: (i) => ({ hud: { points_total: (i + 1) * p.perBatch } }),
      });
      for (const batch of chain) {
        expect((await client.telemetry(p.user, tickets[k], batch)).status).toBe(
          200,
        );
      }
    }
    at(offsetMs + 121 * SEC);
    for (const [k, p] of [A, B].entries()) {
      const total = (p.samples.px.length / 100) * p.perBatch;
      await client.finish(p.user, tickets[k], 'finished', {
        drift_points: total,
      });
    }
    return ta;
  }

  it('voids a 320 km/h player, keeps the clean one, stores flags and retains evidence', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    // 150 km/h at 75° = 4 pts/tick; 320 km/h at 20° = 2.5 pts/tick.
    const ta = await playDuel(
      0,
      {
        user: a,
        samples: drive([{ ticks: 400, kmh: 150, deg: 75 }]),
        perBatch: 400,
      },
      {
        user: b,
        samples: drive([{ ticks: 400, kmh: 320, deg: 20 }], { z: 50_000 }),
        perBatch: 250,
      },
    );

    const res = await validation.validateMatch(ta.claims.match_id);
    expect(res.matchHeld).toBe(false);
    expect(res.participants.map((p) => [p.slot, p.verdict, p.reasons])).toEqual(
      [
        [0, 'none', []],
        [1, 'void', ['max_speed']],
      ],
    );
    expect(res.participants[0].score.stats.drift_points).toBe(1600);

    const flags = await h.conn
      .model(AntiCheatFlag.name)
      .find({ matchId: ta.claims.match_id })
      .lean<any[]>();
    expect(flags.map((f) => [f.slot, f.level, f.status])).toEqual([
      [1, 'void', 'open'],
    ]);

    const kept = await h.conn
      .model(MatchTelemetry.name)
      .countDocuments({ matchId: ta.claims.match_id, expireAt: null });
    expect(kept).toBe(8);

    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    expect(doc.participants.map((p) => p.validation?.level)).toEqual([
      'none',
      'void',
    ]);

    // Re-validation is idempotent: still one flag row.
    await validation.validateMatch(ta.claims.match_id);
    expect(
      await h.conn
        .model(AntiCheatFlag.name)
        .countDocuments({ matchId: ta.claims.match_id }),
    ).toBe(1);
  });

  it('stored validations feed the outlier baseline; repeat opponents are counted per day', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const ids: string[] = [];
    for (let k = 0; k < 3; k++) {
      const t = await playDuel(
        (k + 1) * 600 * SEC,
        {
          user: a,
          samples: drive([{ ticks: 100 * (k + 1), kmh: 150, deg: 75 }]),
          perBatch: 400,
        },
        {
          user: b,
          samples: drive([{ ticks: 100, kmh: 150, deg: 75 }], { z: 50_000 }),
          perBatch: 400,
        },
      );
      const res = await validation.validateMatch(t.claims.match_id);
      expect(res.participants.map((p) => p.verdict)).toEqual(['none', 'none']);
      ids.push(t.claims.match_id);
    }
    const last = (await h.matches.findById(ids[2]).lean())!;
    await expect(
      h.service.recentValidatedPoints(a, 'drift_duel', last, 50),
    ).resolves.toEqual([800, 400]); // newest first, this match excluded
    await expect(h.service.countSharedOnDay(a, b, last.dayKey!)).resolves.toBe(
      3,
    );
  });
});
