import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { buildDefaultRankConfigPayload } from './defaults/default-rank-config';
import { RANK_SIMULATION_DD_ROWS } from './fixtures/rank-simulation-dd-rows';
import {
  calcEliminationDpPositionXp,
  calculateDriftDuelRankXp,
  calculateEliminationRankXp,
  roundXp,
} from './rank-xp.calculator';
import { RankConfigConstants } from './types/rank-config.types';
import {
  DriftDuelRankXpInput,
  EliminationLobbyPeer,
  RankedMode,
  RankMatchOutcome,
} from './types/rank-xp.types';

const config = buildDefaultRankConfigPayload() as RankConfigConstants;

const RANK_BY_NAME: Record<string, PlayerRankNo> = {
  SALIK: PlayerRankNo.SALIK,
  SAQR: PlayerRankNo.SAQR,
  FURSAN: PlayerRankNo.FURSAN,
  AMEER: PlayerRankNo.AMEER,
  MALIK: PlayerRankNo.MALIK,
  'SULTAN X': PlayerRankNo.SULTAN_X,
};

/** Full-rank delta (player − opponent; + = opponent higher) per multiplier. */
const WIN_DELTA: Record<string, number> = {
  '1.4': 2,
  '1.2': 1,
  '1': 0,
  '0.85': -1,
  '0.7': -2,
};
const LOSS_DELTA: Record<string, number> = { '1': 0, '1.2': -1, '1.4': -2 };

/** Inputs that land exactly on each logged bonus tier. */
const DP_INPUT: Record<string, [number, number]> = {
  '+10': [13000, 10000],
  '+6': [12000, 10000],
  '0': [10000, 10000],
  '-4': [8000, 10000],
  '-8': [6000, 10000],
};
const SPEED_INPUT: Record<string, number> = {
  '+5': 165,
  '+3': 140,
  '+1': 110,
  '0': 90,
};
const SINGLE_INPUT: Record<string, number> = {
  '+8': 2500,
  '+5': 1500,
  '+2': 800,
  '0': 300,
};

function grab(mods: string, re: RegExp): string {
  const match = mods.match(re);
  return match ? match[1].replace('−', '-') : '0';
}

type Parsed = { no: string; input: DriftDuelRankXpInput; expected: number };
type Skipped = 'rank-gap' | 'cushion-dp';

/**
 * Rank_Simulation draws bonuses from per-archetype frequencies, so a few rows
 * break Rank_Algorithm: 8 use a rank gap the ladder cannot produce, and 15
 * give Salik/Saqr players a DP penalty that rule 5 waives. Those rows are
 * skipped (P1 plan gap G-15); every other row must match exactly.
 */
function parseRow(
  row: (typeof RANK_SIMULATION_DD_ROWS)[number],
): Parsed | Skipped {
  const cells = row.line.split('|').map((c) => c.trim());
  const [no, , , , result, rxp, mods] = cells;
  const outcome = result.includes('Win')
    ? RankMatchOutcome.WIN
    : result.includes('Loss')
      ? RankMatchOutcome.LOSS
      : RankMatchOutcome.DRAW;
  const mult = grab(mods, /Rank diff ×([0-9.]+)/).replace(/^0$/, '1');
  const delta =
    outcome === RankMatchOutcome.WIN
      ? WIN_DELTA[mult]
      : outcome === RankMatchOutcome.LOSS
        ? LOSS_DELTA[mult]
        : 0;
  const playerRank = RANK_BY_NAME[row.rankBefore];
  const opponentRank = playerRank - delta;
  if (
    opponentRank < PlayerRankNo.SULTAN_X ||
    opponentRank > PlayerRankNo.SALIK
  ) {
    return 'rank-gap';
  }
  const dp = grab(mods, /DP ([+\-−]\d+)/);
  const cushionRank =
    playerRank === PlayerRankNo.SALIK || playerRank === PlayerRankNo.SAQR;
  if (cushionRank && dp.startsWith('-')) {
    return 'cushion-dp';
  }
  const [playerDp, opponentDp] = DP_INPUT[dp];
  const streak = Number(grab(mods, /Streak ×(\d+)/));
  return {
    no: `${row.log} #${no}`,
    expected: Number(rxp.replace('−', '-')),
    input: {
      mode: RankedMode.DRIFT_DUEL,
      outcome,
      playerRank,
      opponentRank: opponentRank as PlayerRankNo,
      playerDriftScore: playerDp,
      opponentDriftScore: opponentDp,
      highestSingleDriftScore:
        SINGLE_INPUT[grab(mods, /Single Drift ([+-]\d+)/)],
      topSpeedKmh: SPEED_INPUT[grab(mods, /Speed ([+-]\d+)/)],
      duelWinStreakBeforeMatch: streak > 0 ? streak - 1 : 0,
    },
  };
}

describe('Rank_Simulation replay: every distinct Drift Duel row', () => {
  const parsed = RANK_SIMULATION_DD_ROWS.map(parseRow);
  const replayable = parsed.filter((p): p is Parsed => typeof p !== 'string');

  it('skips only the rows that contradict Rank_Algorithm (gap G-15)', () => {
    expect(RANK_SIMULATION_DD_ROWS).toHaveLength(265);
    expect(parsed.filter((p) => p === 'rank-gap')).toHaveLength(8);
    expect(parsed.filter((p) => p === 'cushion-dp')).toHaveLength(15);
    expect(replayable).toHaveLength(242);
  });

  it.each(replayable.map((p) => [p.no, p] as const))(
    '%s',
    (_no, { input, expected }) => {
      expect(calculateDriftDuelRankXp(input, config).total_rank_xp).toBe(
        expected,
      );
    },
  );
});

describe('Rank_Algorithm rules (T05)', () => {
  const duel = (over: Partial<DriftDuelRankXpInput>) =>
    calculateDriftDuelRankXp(
      {
        mode: RankedMode.DRIFT_DUEL,
        outcome: RankMatchOutcome.LOSS,
        playerRank: PlayerRankNo.FURSAN,
        opponentRank: PlayerRankNo.FURSAN,
        playerDriftScore: 10000,
        opponentDriftScore: 10000,
        highestSingleDriftScore: 0,
        topSpeedKmh: 0,
        duelWinStreakBeforeMatch: 0,
        ...over,
      },
      config,
    );

  it('rounds half up (Handoff #14)', () => {
    expect(roundXp(17.5)).toBe(18);
    expect(roundXp(21.25)).toBe(21);
    expect(roundXp(-9.6)).toBe(-10);
    expect(roundXp(-11.2)).toBe(-11);
  });

  it('applies the Salik/Saqr cushion: loss −8 and no DP penalty (rule 5)', () => {
    expect(
      duel({ playerRank: PlayerRankNo.SAQR, opponentRank: PlayerRankNo.SAQR })
        .total_rank_xp,
    ).toBe(-8);
    expect(
      duel({
        playerRank: PlayerRankNo.SALIK,
        opponentRank: PlayerRankNo.SALIK,
        playerDriftScore: 5000,
      }).total_rank_xp,
    ).toBe(-8);
    expect(duel({ playerDriftScore: 5000 }).total_rank_xp).toBe(-23);
  });

  it('scores a draw at +5 regardless of rank gap (Handoff #14)', () => {
    expect(
      duel({
        outcome: RankMatchOutcome.DRAW,
        opponentRank: PlayerRankNo.SULTAN_X,
      }).total_rank_xp,
    ).toBe(5);
  });

  it('softens a loss to a higher full rank ×0.8 (RA #3, #24; G-02)', () => {
    // Fursan loses to Ameer (1 higher) and to Malik (2 higher): −15 × 0.8 = −12.
    expect(duel({ opponentRank: PlayerRankNo.AMEER }).total_rank_xp).toBe(-12);
    expect(duel({ opponentRank: PlayerRankNo.MALIK }).total_rank_xp).toBe(-12);
  });

  it('passes the RXP Calculator rounding cases (RA Formulas #20)', () => {
    // Win vs 2+ ranks lower: 25 × 0.70 = 17.5 → 18.
    expect(
      duel({
        outcome: RankMatchOutcome.WIN,
        playerRank: PlayerRankNo.AMEER,
        opponentRank: PlayerRankNo.SAQR,
      }).base_after_multiplier,
    ).toBe(18);
    // Saqr loses to Salik (1 lower): −8 × 1.2 = −9.6 → −10.
    expect(
      duel({ playerRank: PlayerRankNo.SAQR, opponentRank: PlayerRankNo.SALIK })
        .total_rank_xp,
    ).toBe(-10);
    // Saqr loses to Fursan (higher): −8 × 0.8 = −6.4 → −6.
    expect(
      duel({ playerRank: PlayerRankNo.SAQR, opponentRank: PlayerRankNo.FURSAN })
        .total_rank_xp,
    ).toBe(-6);
  });

  it('matches the ladder table (XP per sub-tier and cumulative entry XP)', () => {
    const entry: number[] = [];
    let cum = 0;
    for (const tier of config.ladder) {
      entry.push(cum);
      cum += tier.xpPerSubTier * Math.max(1, tier.subTierCount);
    }
    // RA Formulas #16 (GDD 2026-10-21).
    expect(config.ladder.map((t) => t.xpPerSubTier)).toEqual([
      200, 500, 750, 1000, 2000, 5000,
    ]);
    expect(entry).toEqual([0, 200, 1700, 3950, 6950, 12950]);
    expect(config.demotion.enabled).toBe(false);
    expect(config.decay.enabled).toBe(false);
  });
});

describe('Elimination RankXP (Rank_Algorithm Elimination sheet)', () => {
  const peer = (
    driftScore: number,
    rank = PlayerRankNo.FURSAN,
    outlasted = false,
  ): EliminationLobbyPeer => ({
    rank,
    driftScore,
    position: 0,
    outlastedByPlayer: outlasted,
  });

  it('gives DP standing [+8, +3, 0, 0, −5] in a 5-player lobby (Handoff #14, G-03)', () => {
    const scores = [5000, 4000, 3000, 2000, 1000];
    const xp = scores.map((mine) =>
      calcEliminationDpPositionXp(
        mine,
        scores.filter((s) => s !== mine).map((s) => peer(s)),
        config.elimination,
      ),
    );
    expect(xp).toEqual([8, 3, 0, 0, -5]);
  });

  it('lets tied DP share the better rank and honours an explicit table', () => {
    expect(
      calcEliminationDpPositionXp(
        5000,
        [peer(5000), peer(1), peer(1), peer(1)],
        config.elimination,
      ),
    ).toBe(8);
    expect(
      calcEliminationDpPositionXp(
        3000,
        [peer(5000), peer(4000), peer(2000), peer(1000)],
        {
          ...config.elimination,
          dpPositionXpByRank: [8, 3, 3, 0, -5],
        },
      ),
    ).toBe(3);
  });

  const elim = (
    position: number,
    playerRank: PlayerRankNo,
    playerDp: number,
    peers: EliminationLobbyPeer[],
    extra: { single?: number; speed?: number } = {},
  ) =>
    calculateEliminationRankXp(
      {
        mode: RankedMode.ELIMINATION,
        position,
        lobbySize: 5,
        playerDriftScore: playerDp,
        highestSingleDriftScore: extra.single ?? 0,
        topSpeedKmh: extra.speed ?? 0,
        reachedFinal3: position <= 3,
        playerRank,
        peers,
      },
      config,
    ).total_rank_xp;

  it('RS Good #006 total: 1st +50 = 30 + DP 8 + Final 3 5 + outlast higher 5 + same 2', () => {
    const peers = [
      peer(4000, PlayerRankNo.AMEER, true),
      peer(3000, PlayerRankNo.FURSAN, true),
      peer(2000, PlayerRankNo.SAQR, true),
      peer(1000, PlayerRankNo.SAQR, true),
    ];
    expect(elim(1, PlayerRankNo.FURSAN, 6000, peers)).toBe(50);
  });

  it('RS Good #007: 4th "Base placement" = +4 (outlasted a lower rank)', () => {
    const peers = [
      peer(6000),
      peer(5000),
      peer(1000, PlayerRankNo.SALIK, true),
      peer(4000),
    ];
    expect(elim(4, PlayerRankNo.SAQR, 3000, peers)).toBe(4);
  });

  it('RS Average #105: 5th at Fursan "DP −5" = −5; RS Good #027: 5th at Saqr = 0 (cushion)', () => {
    const peers = [peer(6000), peer(5000), peer(4000), peer(3000)];
    expect(elim(5, PlayerRankNo.FURSAN, 1000, peers)).toBe(-5);
    expect(elim(5, PlayerRankNo.SAQR, 1000, peers)).toBe(0);
  });

  it('RS Good #013: 2nd +34 = 20 + DP 8 + Final 3 5 + speed 1', () => {
    const peers = [
      peer(5000),
      peer(4000, PlayerRankNo.SALIK, true),
      peer(3000, PlayerRankNo.SALIK, true),
      peer(2000, PlayerRankNo.SALIK, true),
    ];
    expect(elim(2, PlayerRankNo.SAQR, 6000, peers, { speed: 105 })).toBe(34);
  });
});
