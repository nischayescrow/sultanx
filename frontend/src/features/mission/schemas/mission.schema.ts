import * as z from "zod";
import { NUMBER_REQUIRED } from "../../game-config/numberBox";
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from "../mission.type";

export const MissionTypeOptions = [
  { value: MissionType.DAILY, label: "Daily" },
  { value: MissionType.WEEKLY, label: "Weekly" },
] as const;

export const MissionTaskTypeOptions = [
  { value: MissionTaskType.SR1, label: "Play Time (minutes)" },
  { value: MissionTaskType.SR2, label: "Drift Point" },
  { value: MissionTaskType.SR3, label: "Highest DP in One Drift" },
  { value: MissionTaskType.SR4, label: "Top Speed when Drifting" },
  { value: MissionTaskType.SR5, label: "Match Result (wins)" },
  { value: MissionTaskType.SR6, label: "Win Streak" },
] as const;

export const MissionModeOptions = [
  { value: MissionMode.DRIFT_DUEL, label: "Drift Duel" },
  { value: MissionMode.ELIMINATION, label: "Elimination" },
  { value: MissionMode.DRIFT_CLUB, label: "Drift Club" },
  { value: MissionMode.TRAINING, label: "Training" },
] as const;

export const MissionMatchTypeOptions = [
  { value: MissionMatchType.SINGLE_MATCH, label: "Single Match" },
  { value: MissionMatchType.CUMULATIVE, label: "Cumulative" },
] as const;

export const MissionDifficultyOptions = [
  { value: MissionDifficulty.EASY, label: "Easy" },
  { value: MissionDifficulty.MEDIUM, label: "Medium" },
  { value: MissionDifficulty.HARD, label: "Hard" },
] as const;

const typeEnum = z.enum(
  Object.values(MissionType) as [string, ...string[]],
);
const taskTypeEnum = z.enum(
  Object.values(MissionTaskType) as [string, ...string[]],
);
const modeEnum = z.enum(Object.values(MissionMode) as [string, ...string[]]);
const matchTypeEnum = z.enum(
  Object.values(MissionMatchType) as [string, ...string[]],
);
const difficultyEnum = z.enum(
  Object.values(MissionDifficulty) as [string, ...string[]],
);

export const MissionFormSchema = z
  .object({
    missionId: z.number({ error: NUMBER_REQUIRED }).int().min(1, "Mission id must be >= 1"),
    seasonId: z.number({ error: NUMBER_REQUIRED }).int().min(1, "Season id must be >= 1"),
    type: typeEnum,
    week: z.number().int().min(1).nullable().optional(),
    day: z.number().int().min(1).nullable().optional(),
    taskType: taskTypeEnum,
    mode: modeEnum,
    matchType: matchTypeEnum,
    target: z.number({ error: NUMBER_REQUIRED }).min(0, "Target must be >= 0"),
    missionText: z.string().min(1, "Mission text is required!"),
    rewardId: z.string().min(1, "Reward id is required!"),
    difficulty: difficultyEnum,
    isActive: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.type === MissionType.DAILY && (data.day == null || data.day < 1)) {
      ctx.addIssue({
        code: "custom",
        path: ["day"],
        message: "Day is required for daily missions",
      });
    }
    if (
      data.type === MissionType.WEEKLY &&
      (data.week == null || data.week < 1)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["week"],
        message: "Week is required for weekly missions",
      });
    }
  });

export type MissionFormType = z.infer<typeof MissionFormSchema>;

export const missionDefaultValues: MissionFormType = {
  missionId: 1,
  seasonId: 1,
  type: MissionType.DAILY,
  week: null,
  day: 1,
  taskType: MissionTaskType.SR1,
  mode: MissionMode.DRIFT_DUEL,
  matchType: MissionMatchType.CUMULATIVE,
  target: 1,
  missionText: "",
  rewardId: "",
  difficulty: MissionDifficulty.EASY,
  isActive: true,
};

export const toMissionPayload = (data: MissionFormType) => ({
  missionId: data.missionId,
  seasonId: data.seasonId,
  type: data.type,
  week: data.type === MissionType.WEEKLY ? data.week : null,
  day: data.type === MissionType.DAILY ? data.day : null,
  taskType: data.taskType,
  mode: data.mode,
  matchType: data.matchType,
  target: data.target,
  missionText: data.missionText.trim(),
  rewardId: data.rewardId.trim(),
  difficulty: data.difficulty,
  isActive: data.isActive,
});
