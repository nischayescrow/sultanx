import { RANK_NAMES } from '@/modules/config/keys/rank.schema';
import { ScoringService } from '@/modules/scoring/scoring.service';
import { TICK_HZ } from '@/modules/scoring/scoring.types';
import { BOT_PROFILES, botSamples } from './bot-trace';

describe('bot trace (P1 T16, Q-1)', () => {
  const scoring = new ScoringService();
  const score = (seed: number, rank: (typeof RANK_NAMES)[number], s = 120) =>
    scoring.scoreBatches([
      {
        tick_start: 0,
        tick_count: s * TICK_HZ,
        samples: botSamples(seed, BOT_PROFILES[rank], s * TICK_HZ),
      },
    ]);

  it('same seed → same samples and score; another seed differs', () => {
    expect(botSamples(42, BOT_PROFILES.fursan, 600)).toEqual(
      botSamples(42, BOT_PROFILES.fursan, 600),
    );
    expect(score(42, 'fursan').total_q).toBe(score(42, 'fursan').total_q);
    expect(score(42, 'fursan').total_q).not.toBe(score(43, 'fursan').total_q);
  });

  it('every sample array has one entry per tick', () => {
    const samples = botSamples(7, BOT_PROFILES.saqr, 2_400);
    for (const arr of Object.values(samples)) expect(arr).toHaveLength(2_400);
  });

  it('scores stay inside the profile envelope and rise with rank', () => {
    const mean = (rank: (typeof RANK_NAMES)[number]) => {
      let total = 0;
      for (let seed = 1; seed <= 20; seed++) {
        total += score(seed, rank).stats.drift_points;
      }
      return total / 20;
    };
    const means = RANK_NAMES.map(mean);
    for (let i = 1; i < means.length; i++) {
      expect(means[i]).toBeGreaterThan(means[i - 1]);
    }
    // Never above the H-D1 bound (125 pts/s × 120 s).
    for (const rank of RANK_NAMES) {
      expect(score(99, rank).stats.drift_points).toBeLessThanOrEqual(15_000);
    }
  });
});
