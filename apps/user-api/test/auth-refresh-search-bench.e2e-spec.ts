/**
 * Benchmark: auth refresh concurrency (Redis lock vs unlocked race).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=auth-refresh-search-bench
 */
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { AuthService } from '../src/modules/auth/auth.service';
import { RedisService } from '../src/modules/redis/redis.service';

type RefreshOutcome = {
  ok: boolean;
  ms: number;
  error?: string;
  newRefreshToken?: string;
};

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function mongoUserIdFromAccessToken(accessToken: string): string {
  const payload = JSON.parse(
    Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
  ) as { user_id?: string };
  if (!payload.user_id) throw new Error('JWT missing user_id');
  return String(payload.user_id);
}

async function parallelRefresh(
  count: number,
  runOne: () => Promise<{ refresh_token?: string }>,
): Promise<RefreshOutcome[]> {
  const settled = await Promise.allSettled(
    Array.from({ length: count }, async () => {
      const t0 = performance.now();
      try {
        const res = await runOne();
        return {
          ok: true,
          ms: performance.now() - t0,
          newRefreshToken: res.refresh_token,
        };
      } catch (error) {
        return {
          ok: false,
          ms: performance.now() - t0,
          error: String((error as Error)?.message ?? error),
        };
      }
    }),
  );
  return settled.map((s) =>
    s.status === 'fulfilled'
      ? s.value
      : { ok: false, ms: 0, error: String(s.reason) },
  );
}

describe('Auth refresh concurrency benchmarks (e2e)', () => {
  let h: E2eHarness;
  let authService: AuthService;
  let redis: RedisService;

  const report: { refresh: unknown[]; verdict: unknown } = {
    refresh: [],
    verdict: {},
  };

  beforeAll(async () => {
    h = await createE2eHarness();
    authService = h.app.get(AuthService);
    redis = h.app.get(RedisService);
  }, 180000);

  afterAll(async () => {
    // eslint-disable-next-line no-console
    console.log(
      '\n========== BENCH REPORT ==========\n' +
        JSON.stringify(report, null, 2) +
        '\n==================================\n',
    );
    await closeHarness(h);
  }, 180000);

  async function guestWithBackoff(label: string): Promise<{
    session: GuestSession;
    mongoUserId: string;
  }> {
    let lastErr: unknown;
    for (let i = 0; i < 8; i++) {
      try {
        const session = await h.auth(`${label}-${i}-${Date.now()}`);
        const mongoUserId = mongoUserIdFromAccessToken(session.accessToken);
        h.cleanup.trackUser(mongoUserId);
        return { session, mongoUserId };
      } catch (error) {
        lastErr = error;
        const msg = String((error as Error)?.message ?? error);
        if (msg.includes('429') || msg.includes('Too Many')) {
          await sleep(1200 + i * 400);
          continue;
        }
        throw error;
      }
    }
    throw lastErr;
  }

  describe('Refresh concurrency', () => {
    it('single refresh rotates session hash; lock serializes N=2', async () => {
      const { session, mongoUserId } = await guestWithBackoff('hash-rotate');
      const before = await redis.hget(`sessions:${mongoUserId}`, 'hashedToken');
      const once = await authService.refreshToken(session.refreshToken);
      const after = await redis.hget(`sessions:${mongoUserId}`, 'hashedToken');

      const g2 = await guestWithBackoff('n2-lock');
      const outcomes = await parallelRefresh(2, () =>
        authService.refreshToken(g2.session.refreshToken),
      );

      report.refresh.push({
        hashRotate: {
          changed: before !== after,
          onceOk: !!once.refresh_token,
        },
        n2: {
          successes: outcomes.filter((o) => o.ok).length,
          failures: outcomes.filter((o) => !o.ok).length,
          errors: outcomes.filter((o) => !o.ok).map((o) => o.error),
        },
      });

      expect(before).toBeTruthy();
      expect(after).toBeTruthy();
      expect(after).not.toBe(before);
      expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
      expect(outcomes.filter((o) => !o.ok)).toHaveLength(1);
    }, 120000);

    async function runBurst(
      mode: 'LOCKED' | 'UNLOCKED_SIM',
      parallel: number,
      rounds: number,
    ) {
      const samples: unknown[] = [];

      for (let round = 0; round < rounds; round++) {
        const { session, mongoUserId } = await guestWithBackoff(
          `ref-${mode}-${parallel}-r${round}`,
        );
        await sleep(50);

        const outcomes = await parallelRefresh(parallel, () =>
          authService.refreshToken(session.refreshToken),
        );

        const successes = outcomes.filter((o) => o.ok).length;
        const winner = outcomes.find((o) => o.ok && o.newRefreshToken);
        let winnerStillValid = false;
        if (winner?.newRefreshToken) {
          try {
            await authService.refreshToken(winner.newRefreshToken);
            winnerStillValid = true;
          } catch {
            winnerStillValid = false;
          }
        }

        samples.push({
          round: round + 1,
          successes,
          failures: parallel - successes,
          exactlyOneSuccess: successes === 1,
          multiSuccess: successes > 1,
          medianMs: Math.round(median(outcomes.map((o) => o.ms))),
          errors: outcomes
            .filter((o) => !o.ok)
            .map((o) => (o.error ?? '').slice(0, 60)),
          winnerStillValid,
          mongoUserId,
        });

        await sleep(300);
      }

      const exactlyOneRate =
        samples.filter((s: any) => s.exactlyOneSuccess).length / samples.length;
      const multiRate =
        samples.filter((s: any) => s.multiSuccess).length / samples.length;
      const avgSuccesses =
        samples.reduce((a: number, s: any) => a + s.successes, 0) /
        samples.length;
      const winnerOkRate =
        samples.filter((s: any) => s.winnerStillValid).length / samples.length;

      const block = {
        mode,
        parallel,
        rounds,
        exactlyOneSuccessRate: Number(exactlyOneRate.toFixed(2)),
        multiSuccessRate: Number(multiRate.toFixed(2)),
        avgSuccesses: Number(avgSuccesses.toFixed(2)),
        winnerStillValidRate: Number(winnerOkRate.toFixed(2)),
        samples,
      };
      report.refresh.push(block);
      return block;
    }

    it('compares LOCKED vs UNLOCKED across N=2,5,10 (3 rounds each)', async () => {
      const lockedBlocks = [];
      const unlockedBlocks = [];

      for (const n of [2, 5, 10]) {
        lockedBlocks.push(await runBurst('LOCKED', n, 3));
      }

      const tryLockSpy = jest.spyOn(redis, 'tryLock').mockResolvedValue(true);
      const unlockSpy = jest.spyOn(redis, 'unlock').mockResolvedValue(true);
      try {
        for (const n of [2, 5, 10]) {
          unlockedBlocks.push(await runBurst('UNLOCKED_SIM', n, 3));
        }
      } finally {
        tryLockSpy.mockRestore();
        unlockSpy.mockRestore();
      }

      const lockedAvg =
        lockedBlocks.reduce((a, b) => a + b.avgSuccesses, 0) /
        lockedBlocks.length;
      const unlockedAvg =
        unlockedBlocks.reduce((a, b) => a + b.avgSuccesses, 0) /
        unlockedBlocks.length;
      const lockedOneRate =
        lockedBlocks.reduce((a, b) => a + b.exactlyOneSuccessRate, 0) /
        lockedBlocks.length;
      const unlockedMultiRate =
        unlockedBlocks.reduce((a, b) => a + b.multiSuccessRate, 0) /
        unlockedBlocks.length;

      const verdict = {
        lockedAvgSuccessesPerBurst: Number(lockedAvg.toFixed(2)),
        unlockedAvgSuccessesPerBurst: Number(unlockedAvg.toFixed(2)),
        lockedExactlyOneSuccessRate: Number(lockedOneRate.toFixed(2)),
        unlockedMultiSuccessRate: Number(unlockedMultiRate.toFixed(2)),
        improvement:
          unlockedAvg > lockedAvg * 1.5
            ? 'YES — lock sharply reduces multi-success races'
            : unlockedAvg > lockedAvg
              ? 'PARTIAL — lock better but race still noisy'
              : 'NO clear improvement in this run',
      };
      report.verdict = { ...(report.verdict as object), refresh: verdict };

      // Unlocked race should multi-succeed; locked should be far lower.
      expect(unlockedAvg).toBeGreaterThan(lockedAvg);
      expect(unlockedAvg).toBeGreaterThanOrEqual(3);
      expect(lockedAvg).toBeLessThanOrEqual(1.35);
      expect(lockedOneRate).toBeGreaterThanOrEqual(0.7);
    }, 300000);
  });
});
