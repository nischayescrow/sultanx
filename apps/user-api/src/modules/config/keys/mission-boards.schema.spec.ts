import { CONFIG_REGISTRY } from './registry';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  liveMissionPassChange,
  MISSION_BOARDS_DEFAULTS,
  missionBoardsSchema,
  toBoardRow,
} from './mission-boards.schema';
import { GDD_MISSION_BOARDS } from '@/modules/mission/testing/gdd-mission-boards.fixture';
import { bpxpRampIssues } from '@/modules/mission/mission-board.rules';

const clone = () => structuredClone(MISSION_BOARDS_DEFAULTS);
const issuesOf = (payload: unknown) =>
  JSON.stringify(missionBoardsSchema.safeParse(payload).error?.issues ?? []);

describe('mission_boards key (ADM-48, MF5)', () => {
  it('is registered: Design edits; defaults = BP1 Desert Crown Feb 2027 + BP2 Night Falcon Mar 2027 (BF19)', () => {
    expect(CONFIG_REGISTRY.mission_boards.editors).toEqual([UserRole.DESIGN]);
    expect(missionBoardsSchema.parse(MISSION_BOARDS_DEFAULTS)).toEqual(
      MISSION_BOARDS_DEFAULTS,
    );
    expect(
      MISSION_BOARDS_DEFAULTS.passes.map((p) => [p.pass_id, p.name, p.month]),
    ).toEqual([
      ['BP1', 'BP1 Desert Crown', '2027-02'],
      ['BP2', 'BP2 Night Falcon', '2027-03'],
    ]);
  });

  it('the seed is the GDD board, row for row (ids, tasks, targets, difficulty, BPXP)', () => {
    MISSION_BOARDS_DEFAULTS.passes.forEach((pass, i) => {
      const gdd = GDD_MISSION_BOARDS.filter((g) => g.pass === i + 1);
      expect(pass.missions.map(toBoardRow)).toEqual(
        gdd.map(({ pass: _p, text: _t, rc: _rc, ...row }) => row),
      );
      expect(pass.missions.map((m) => m.text.en)).toEqual(
        gdd.map((g) => g.text),
      );
    });
  });

  it('6,500 BPXP per pass (3,250 + 3,250), above the 5,100 tier 30 needs (127 %); BPXP ramps (R13)', () => {
    for (const pass of MISSION_BOARDS_DEFAULTS.passes) {
      expect(pass.missions.reduce((n, m) => n + m.bpxp, 0)).toBe(6_500);
      expect(bpxpRampIssues(pass.missions.map(toBoardRow))).toEqual([]);
    }
  });

  it('BPXP edits validate while they keep the rules; a change that breaks them is refused', () => {
    const ok = clone();
    ok.passes[0].missions.find((m) => m.id === 'W1-M1')!.bpxp = 120;
    expect(missionBoardsSchema.safeParse(ok).success).toBe(true);

    const ramp = clone();
    // W1 Medium above W1 Hard (145): breaks "rises with difficulty".
    ramp.passes[0].missions.find((m) => m.id === 'W1-M1')!.bpxp = 150;
    expect(issuesOf(ramp)).toMatch(/R13/);

    const low = clone();
    low.passes[1].missions.forEach((m) => (m.bpxp = Math.floor(m.bpxp / 2)));
    expect(issuesOf(low)).toMatch(/below the 5100 that tier 30 needs/);
  });

  it.each([
    [
      'a weekly SR3 marked Hard (R8)',
      (c: ReturnType<typeof clone>) =>
        (c.passes[0].missions.find((m) => m.id === 'W1-M3')!.difficulty =
          'hard'),
      /R8/,
    ],
    [
      'an Elimination streak (R6)',
      (c: ReturnType<typeof clone>) =>
        (c.passes[0].missions.find((m) => m.id === 'W1-M6')!.mode =
          'elimination'),
      /R6/,
    ],
    [
      'a daily 4-win streak (max 3)',
      (c: ReturnType<typeof clone>) =>
        (c.passes[0].missions.find((m) => m.id === 'D24-S2')!.target = 4),
      /at most 3/,
    ],
    [
      'a missing mission',
      (c: ReturnType<typeof clone>) => c.passes[0].missions.pop(),
      /56 daily \+ 24 weekly/,
    ],
    [
      'a duplicate id',
      (c: ReturnType<typeof clone>) =>
        (c.passes[0].missions[1].id = c.passes[0].missions[0].id),
      /listed twice/,
    ],
  ])('refuses %s', (_label, mutate, pattern) => {
    const c = clone();
    mutate(c);
    expect(issuesOf(c)).toMatch(pattern);
  });

  it('LEAD approval for a live pass: in Feb 2027 a BP1 change needs it, a BP2 change does not', () => {
    const feb = new Date('2027-02-15T09:00:00Z');
    const bp1 = clone();
    bp1.passes[0].missions[0].bpxp = 36;
    expect(liveMissionPassChange(bp1, MISSION_BOARDS_DEFAULTS, feb)).toBe(
      'live mission board: BP1',
    );
    const bp2 = clone();
    bp2.passes[1].missions[0].bpxp = 36;
    expect(liveMissionPassChange(bp2, MISSION_BOARDS_DEFAULTS, feb)).toBeNull();
    // Before the season every pass is editable without approval.
    expect(
      liveMissionPassChange(
        bp1,
        MISSION_BOARDS_DEFAULTS,
        new Date('2026-10-24'),
      ),
    ).toBeNull();
    // The registry rule uses the server clock.
    expect(
      CONFIG_REGISTRY.mission_boards.approval!(
        MISSION_BOARDS_DEFAULTS,
        MISSION_BOARDS_DEFAULTS,
      ),
    ).toBeNull();
  });
});
