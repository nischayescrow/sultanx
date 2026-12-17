import {
  achievementRows,
  bpxpOfMissions,
  emptyProgress,
  levelSnap,
  levelsReached,
  rankRewardOf,
} from './match-progress';
import { cumulativeLxp } from '@/modules/playerlevel/level-curve';

describe('match-progress (G06 post-match block)', () => {
  describe('levelSnap (Level Rewards R1: N → N+1 costs 100 × N)', () => {
    it('PST-05b worked example: L27 2,650 / 2,700 + 93 LXP → L28 43 / 2,800', () => {
      const base27 = cumulativeLxp(27);
      const before = levelSnap(27, base27 + 2650);
      expect(before).toMatchObject({ level: 27, xp: 2650, need: 2700, is_max: false });
      const after = levelSnap(28, base27 + 2650 + 93);
      expect(after).toMatchObject({ level: 28, xp: 43, need: 2800 });
      expect(levelsReached(before, after)).toEqual([28]);
    });

    it('L50 is the cap: bar full, no need, no further level (R8)', () => {
      const s = levelSnap(50, cumulativeLxp(50));
      expect(s).toMatchObject({ level: 50, xp: 0, need: 0, is_max: true });
      expect(levelsReached(levelSnap(49, cumulativeLxp(49)), s)).toEqual([50]);
    });

    it('a multi-level jump lists every level reached', () => {
      expect(levelsReached(levelSnap(1, 0), levelSnap(4, cumulativeLxp(4)))).toEqual([2, 3, 4]);
    });

    it('no level change → no ups', () => {
      expect(levelsReached(levelSnap(3, 300), levelSnap(3, 350))).toEqual([]);
    });
  });

  describe('achievementRows (Achievements R1–R3)', () => {
    const defs = [
      { id: 'ACH-001', task_key: 'win_duels', mode: 'drift_duel', thresholds: [1, 10, 50, 200, 500], titles: ['TTL-014', 'TTL-015', 'TTL-016', 'TTL-017', 'TTL-018'] },
      { id: 'ACH-002', task_key: 'win_in_row', mode: 'drift_duel', thresholds: [2, 5, 10, 20, 50], titles: ['TTL-019', 'TTL-020', 'TTL-021', 'TTL-022', 'TTL-023'] },
      { id: 'ACH-004', task_key: 'stay_top2', mode: 'elimination', thresholds: [1, 10, 50, 200, 500], titles: ['TTL-029', 'TTL-030', 'TTL-031', 'TTL-032', 'TTL-033'] },
    ] as never;

    it('PST-19 worked example: Win Duels 9 → 10 = Silver tier, title + RC', () => {
      const rows = achievementRows(defs, 'drift_duel', { win_duels: { before: 9, after: 10 } }, {
        'ACH-001': [
          { tier: 1, tier_name: 'Bronze', title_id: 'TTL-014', rc: 100 },
          { tier: 2, tier_name: 'Silver', title_id: 'TTL-015', rc: 100 },
        ],
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: 'ACH-001', before: 9, after: 10, tier_before: 1, tier_after: 2 });
      // Bronze was paid earlier: only the tier first reached now is listed
      expect(rows[0].grants).toEqual([{ tier: 2, tier_name: 'Silver', title_id: 'TTL-015', rc: 100 }]);
    });

    it('PST-22a: progress inside a tier has no grant; unchanged counters are left out', () => {
      const rows = achievementRows(defs, 'drift_duel', {
        win_duels: { before: 121, after: 122 },
        win_in_row: { before: 5, after: 5 },
      }, {});
      expect(rows.map((r) => r.id)).toEqual(['ACH-001']);
      expect(rows[0]).toMatchObject({ tier_before: 3, tier_after: 3, grants: [] });
    });

    it('a streak reset (lower after) is still a change; the tier it had stays earned', () => {
      const rows = achievementRows(defs, 'drift_duel', { win_in_row: { before: 4, after: 0 } }, {});
      expect(rows[0]).toMatchObject({ id: 'ACH-002', before: 4, after: 0, tier_before: 1, tier_after: 1 });
    });

    it('BF70 · TC-277: a lost streak keeps the earned tiers (next step Gold, not Bronze)', () => {
      const rows = achievementRows(defs, 'drift_duel', { win_in_row: { before: 1, after: 0 } }, {}, { win_in_row: 2 });
      expect(rows[0]).toMatchObject({ before: 1, after: 0, tier_before: 2, tier_after: 2, grants: [] });
    });

    it('BF70: the next tier of a kept streak still tiers up once', () => {
      const grant = { tier: 3, tier_name: 'Gold', title_id: 'TTL-021', rc: 100 };
      const rows = achievementRows(defs, 'drift_duel', { win_in_row: { before: 9, after: 10 } }, { 'ACH-002': [grant] }, { win_in_row: 2 });
      expect(rows[0]).toMatchObject({ tier_before: 2, tier_after: 3, grants: [grant] });
    });

    it('only the achievements of the mode played', () => {
      const rows = achievementRows(defs, 'elimination', {
        win_duels: { before: 1, after: 2 },
        stay_top2: { before: 62, after: 63 },
      }, {});
      expect(rows.map((r) => r.id)).toEqual(['ACH-004']);
    });
  });

  describe('rankRewardOf (Rank Rewards R1/R3: only what this match paid)', () => {
    const rcGrant = (matchId: string | null) =>
      ({ rc: { granted: 200 }, item: null, meta: { matchId } }) as never;
    const itemGrant = (matchId: string | null) =>
      ({ rc: null, item: { itemCode: 'TRL-005' }, meta: { matchId } }) as never;

    it('first promotion to the rank: RC + item', () => {
      expect(rankRewardOf('fursan', 'm1', rcGrant('m1'), itemGrant('m1'))).toEqual({
        rank: 'fursan',
        rc: 200,
        item_code: 'TRL-005',
      });
    });

    it('new season re-climb: RC again, the item was paid by an earlier match', () => {
      expect(rankRewardOf('fursan', 'm2', rcGrant('m2'), itemGrant('m1'))).toEqual({
        rank: 'fursan',
        rc: 200,
        item_code: null,
      });
    });

    it('same-season re-climb after a demotion: nothing paid now → null', () => {
      expect(rankRewardOf('fursan', 'm3', rcGrant('m1'), itemGrant('m1'))).toBeNull();
    });

    it('no grant rows → null', () => {
      expect(rankRewardOf('fursan', 'm1', null, null)).toBeNull();
    });
  });

  it('bpxpOfMissions (PST-10): the completed missions BPXP; null hides the Pass step', () => {
    // Post-P5a / P6b: W2-M3 completes (+130 BPXP) → Tier 17 50 → Tier 18 80
    expect(bpxpOfMissions([{ bpxp: 130 }, { bpxp: null }])).toBe(130);
    expect(bpxpOfMissions([{ bpxp: 20 }, { bpxp: 15 }])).toBe(35);
    expect(bpxpOfMissions([{ bpxp: null }, {}])).toBeNull();
    expect(bpxpOfMissions([])).toBeNull();
    expect(bpxpOfMissions([{ bpxp: 0 }])).toBeNull();
  });

  it('emptyProgress: nothing changed, no BPXP until the pass is live', () => {
    expect(emptyProgress()).toEqual({ level: null, achievements: [], missions: [], rank_reward: null, bpxp: null });
  });
});
