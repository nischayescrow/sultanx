import { DEFAULT_RANK_LADDER } from './default-rank-config';
import { buildDefaultRankConfigPayload } from './default-rank-config';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RANK_DEFAULTS } from '@/modules/config/keys/rank.schema';
import {
  softResetXpTable,
  subTierSizesOf,
} from '@/modules/player-rank-state/season-rank-reset';

describe('default-rank-config', () => {
  it('includes all six ranks with Rank_Algorithm XP thresholds', () => {
    const byRank = new Map(DEFAULT_RANK_LADDER.map((t) => [t.rank, t]));
    expect(byRank.get(PlayerRankNo.SALIK)?.xpPerSubTier).toBe(200);
    expect(byRank.get(PlayerRankNo.SAQR)?.xpPerSubTier).toBe(500);
    expect(byRank.get(PlayerRankNo.SAQR)?.subTierCount).toBe(3);
    expect(byRank.get(PlayerRankNo.FURSAN)?.xpPerSubTier).toBe(750);
    expect(byRank.get(PlayerRankNo.AMEER)?.xpPerSubTier).toBe(1000);
    expect(byRank.get(PlayerRankNo.MALIK)?.xpPerSubTier).toBe(2000);
    expect(byRank.get(PlayerRankNo.SULTAN_X)?.xpPerSubTier).toBe(5000);
    expect(byRank.get(PlayerRankNo.SULTAN_X)?.subTierCount).toBe(0);
  });

  it('buildDefaultRankConfigPayload is ACTIVE with duel/elim tables', () => {
    const payload = buildDefaultRankConfigPayload();
    expect(payload.status).toBe('active');
    expect(payload.driftDuel.winBaseXp).toBe(25);
    expect(payload.driftDuel.lossBaseXp).toBe(-15);
    expect(payload.elimination.placementXp[0]).toEqual({ place: 1, xp: 30 });
    expect(payload.demotion.salikLandingXp).toBe(250);
    expect(payload.decay.xpPerDay).toBe(20);
  });

  it('GDD 2026-10-21: loss to a higher rank ×0.8, cushion −8, no demotion or decay', () => {
    const payload = buildDefaultRankConfigPayload();
    expect(payload.driftDuel.lossVs1HigherMult).toBe(0.8);
    expect(payload.driftDuel.lossVs2PlusHigherMult).toBe(0.8);
    expect(payload.lowRankCushion).toEqual({
      ranks: [PlayerRankNo.SALIK, PlayerRankNo.SAQR],
      duelLossBaseXp: -8,
    });
    expect(payload.demotion.enabled).toBe(false);
    expect(payload.decay.enabled).toBe(false);
  });

  it('soft-reset table = MROUND(sub-tier size × carry %, 5) on this ladder (RA #21–22)', () => {
    const size = (rank: PlayerRankNo) =>
      DEFAULT_RANK_LADDER.find((t) => t.rank === rank)!.xpPerSubTier;
    const mround5 = (x: number) => Math.round(x / 5) * 5;
    // NEW-10: the key stores carry %; the RXP is calculated on this ladder.
    const xp = softResetXpTable(
      RANK_DEFAULTS.soft_reset,
      subTierSizesOf(DEFAULT_RANK_LADDER),
    );
    const reset = Object.fromEntries(
      Object.entries(RANK_DEFAULTS.soft_reset).map(([peak, row]) => [
        peak,
        { ...row, xp: xp[peak as keyof typeof xp] },
      ]),
    ) as Record<
      keyof typeof RANK_DEFAULTS.soft_reset,
      { rank: string; sub_tier: number | null; carry_pct: number; xp: number }
    >;
    expect(reset.sultan_x.xp).toBe(mround5(size(PlayerRankNo.AMEER) * 0.75));
    // Malik → Fursan III: 750 × 75 % = 562.5 → 565.
    expect(reset.malik).toEqual({
      rank: 'fursan',
      sub_tier: 3,
      carry_pct: 75,
      xp: 565,
    });
    expect(reset.malik.xp).toBe(mround5(size(PlayerRankNo.FURSAN) * 0.75));
    expect(reset.ameer.xp).toBe(mround5(size(PlayerRankNo.SAQR) * 0.75));
    expect(reset.fursan.xp).toBe(mround5(size(PlayerRankNo.SAQR) * 0.5));
    expect(reset.saqr.xp).toBe(mround5(size(PlayerRankNo.SAQR) * 0.25));
    expect(Object.values(reset).map((target) => target.xp)).toEqual([
      750, 565, 375, 250, 125, 0,
    ]);
  });

  it('BF21 §95.26: rank-config decay is deprecated and nothing reads it', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path');
    const root = path.resolve(__dirname, '../../..');
    const readers: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (
          e.name.endsWith('.ts') &&
          !e.name.endsWith('.spec.ts') &&
          !p.includes(`${path.sep}testing${path.sep}`) &&
          /\.decay\b|\bDEFAULT_RANK_DECAY\b/.test(fs.readFileSync(p, 'utf8'))
        ) {
          readers.push(path.relative(root, p));
        }
      }
    };
    walk(path.join(root, 'modules'));
    // Only the default builder still writes it (stored versions keep the shape).
    expect(readers.map((r) => r.split(path.sep).join('/'))).toEqual([
      'modules/rank-config/defaults/default-rank-config.ts',
    ]);
  });
});
