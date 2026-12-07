import { ECONOMY_DEFAULTS } from '../config/keys/economy.schema';
import {
  BPXP_PER_PASS,
  DAILY_SR6_MAX_TARGET,
  dailyDifficultyForDay,
  difficultyCode,
  expectedDifficulty,
  missionPassTotals,
  missionRc,
  MISSIONS_PER_PASS,
  SR5_ELIMINATION_TOP_N,
  validateMissionBoard,
  WEEKLY_DIFFICULTY_BY_TASK,
} from './mission-board.rules';
import { GDD_MISSION_BOARDS } from './testing/gdd-mission-boards.fixture';
import {
  MissionDifficulty,
  MissionMode,
  MissionTaskType,
  MissionType,
} from './types/mission.type';

const table = ECONOMY_DEFAULTS.mission_rc_table;
const pass = (n: 1 | 2) => GDD_MISSION_BOARDS.filter((m) => m.pass === n);

describe('Mission Machine board rules (GDD 2026-10-24, MF5)', () => {
  it('RC table: daily 15/20/35, weekly 35/55/80 (E/M/H)', () => {
    expect(missionRc(MissionType.DAILY, MissionDifficulty.EASY, table)).toBe(15);
    expect(missionRc(MissionType.DAILY, MissionDifficulty.MEDIUM, table)).toBe(
      20,
    );
    expect(missionRc(MissionType.DAILY, MissionDifficulty.HARD, table)).toBe(35);
    expect(missionRc(MissionType.WEEKLY, MissionDifficulty.EASY, table)).toBe(
      35,
    );
    expect(
      missionRc(MissionType.WEEKLY, MissionDifficulty.MEDIUM, table),
    ).toBe(55);
    expect(missionRc(MissionType.WEEKLY, MissionDifficulty.HARD, table)).toBe(
      80,
    );
    expect(difficultyCode(MissionDifficulty.HARD)).toBe('h');
  });

  it('weekly difficulty: SR3/SR4 Easy · SR1/SR2 Medium · SR5/SR6 Hard (R8)', () => {
    expect(WEEKLY_DIFFICULTY_BY_TASK).toEqual({
      SR1: MissionDifficulty.MEDIUM,
      SR2: MissionDifficulty.MEDIUM,
      SR3: MissionDifficulty.EASY,
      SR4: MissionDifficulty.EASY,
      SR5: MissionDifficulty.HARD,
      SR6: MissionDifficulty.HARD,
    });
  });

  it('daily difficulty: days 1–2 Easy · 3–5 Medium · 6–7 Hard, every week (R9)', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(dailyDifficultyForDay)).toEqual([
      'EASY',
      'EASY',
      'MEDIUM',
      'MEDIUM',
      'MEDIUM',
      'HARD',
      'HARD',
    ]);
    // BP2 runs on from day 29 (= day 1 of its week).
    expect(dailyDifficultyForDay(29)).toBe(MissionDifficulty.EASY);
    expect(dailyDifficultyForDay(56)).toBe(MissionDifficulty.HARD);
  });

  it.each([1, 2] as const)(
    'BP%i board: 24 weekly + 56 daily, every row valid against the rules and the RC table',
    (n) => {
      const rows = pass(n);
      expect(
        rows.filter((r) => r.type === MissionType.WEEKLY).length,
      ).toBe(MISSIONS_PER_PASS.weekly);
      expect(rows.filter((r) => r.type === MissionType.DAILY).length).toBe(
        MISSIONS_PER_PASS.daily,
      );
      expect(validateMissionBoard(rows, table)).toEqual([]);
    },
  );

  it.each([1, 2] as const)(
    'BP%i worked example: 2,640 RC (1,360 weekly + 1,280 daily) and 6,500 BPXP (3,250 + 3,250)',
    (n) => {
      const totals = missionPassTotals(pass(n), table);
      expect(totals.weekly.rc).toBe(1_360);
      expect(totals.daily.rc).toBe(1_280);
      expect(totals.rc).toBe(2_640);
      expect(totals.weekly.bpxp).toBe(BPXP_PER_PASS.weekly);
      expect(totals.daily.bpxp).toBe(BPXP_PER_PASS.daily);
      expect(totals.bpxp).toBe(6_500);
    },
  );

  it('SR6 streaks are Drift Duel only; W1/W5 streak target 3; Elimination SR5 = finish top 2', () => {
    const sr6 = GDD_MISSION_BOARDS.filter(
      (m) => m.taskType === MissionTaskType.SR6,
    );
    expect(sr6.every((m) => m.mode === MissionMode.DRIFT_DUEL)).toBe(true);
    const w = (id: string) => GDD_MISSION_BOARDS.find((m) => m.id === id)!;
    expect(w('W1-M6').target).toBe(3);
    expect(w('W5-M6').target).toBe(3);
    const elimSr5 = GDD_MISSION_BOARDS.filter(
      (m) =>
        m.taskType === MissionTaskType.SR5 &&
        m.mode === MissionMode.ELIMINATION,
    );
    expect(elimSr5.length).toBeGreaterThan(0);
    expect(
      elimSr5.every((m) =>
        m.text.startsWith(`Finish Top ${SR5_ELIMINATION_TOP_N}`),
      ),
    ).toBe(true);
  });

  it('daily win streaks are at most 3 (D24-S2 / D52-S2 = 3, GDD 2026-10-26); weekly streaks go to 5', () => {
    expect(DAILY_SR6_MAX_TARGET).toBe(3);
    const daily = GDD_MISSION_BOARDS.filter(
      (m) => m.type === MissionType.DAILY && m.taskType === MissionTaskType.SR6,
    );
    expect(Math.max(...daily.map((m) => m.target))).toBe(3);
    expect(
      ['D24-S2', 'D52-S2'].map(
        (id) => GDD_MISSION_BOARDS.find((m) => m.id === id)!.target,
      ),
    ).toEqual([3, 3]);
    const d24 = GDD_MISSION_BOARDS.find((m) => m.id === 'D24-S2')!;
    expect(
      validateMissionBoard([{ ...d24, target: 4 }]).map((i) => i.rule),
    ).toEqual(['streak']);
    const w4m6 = GDD_MISSION_BOARDS.find((m) => m.id === 'W4-M6')!;
    expect(w4m6.target).toBe(5);
    expect(validateMissionBoard([w4m6])).toEqual([]);
  });

  it('flags a wrong difficulty, a non-Duel streak, an SR5 in Drift Club, a repeated task type and a wrong RC', () => {
    const base = pass(1);
    const w1m3 = base.find((m) => m.id === 'W1-M3')!;
    const d01 = base.filter((m) => m.day === 1);
    const issues = validateMissionBoard(
      [
        { ...w1m3, difficulty: MissionDifficulty.MEDIUM },
        {
          ...base.find((m) => m.id === 'W1-M6')!,
          mode: MissionMode.ELIMINATION,
        },
        {
          ...base.find((m) => m.id === 'W1-M5')!,
          mode: MissionMode.DRIFT_CLUB,
        },
        d01[0],
        { ...d01[1], taskType: d01[0].taskType, rc: 20 },
      ],
      table,
    );
    expect(issues.map((i) => `${i.id}:${i.rule}`).sort()).toEqual(
      [
        'W1-M3:R8',
        'W1-M3:R14',
        'W1-M6:R6',
        'W1-M5:R5',
        'D01-S2:R10',
        'D01-S2:R14',
      ].sort(),
    );
  });

  it('expectedDifficulty reads the week rule for weekly and the day rule for daily rows', () => {
    expect(
      expectedDifficulty({
        type: MissionType.WEEKLY,
        taskType: MissionTaskType.SR1,
        day: null,
      }),
    ).toBe(MissionDifficulty.MEDIUM);
    expect(
      expectedDifficulty({
        type: MissionType.DAILY,
        taskType: MissionTaskType.SR1,
        day: 6,
      }),
    ).toBe(MissionDifficulty.HARD);
  });
});
