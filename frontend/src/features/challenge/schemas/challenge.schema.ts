import * as z from "zod";
import { ChallengeMetric, ChallengeStatus } from "../challenge.type";

export const ChallengeStatusOptions = [
  { value: ChallengeStatus.ACTIVE, label: "Active" },
  { value: ChallengeStatus.INACTIVE, label: "Inactive" },
] as const;

export const ChallengeMetricOptions = [
  { value: ChallengeMetric.HIGHEST_DRIFT_SCORE, label: "Highest Drift Score" },
  {
    value: ChallengeMetric.LONGEST_DRIFT_TIME,
    label: "Longest Drift",
  },
] as const;

const metricEnum = z.enum(
  Object.values(ChallengeMetric) as [string, ...string[]],
);

const statusEnum = z.enum(
  Object.values(ChallengeStatus) as [string, ...string[]],
);

export const ChallengeFormSchema = z.object({
  code: z
    .string()
    .min(1, "Code is required!")
    .regex(
      /^[A-Za-z0-9_]+$/,
      "Code may only contain letters, numbers, and underscores",
    ),
  name: z.string().min(1, "Name is required!"),
  description: z.string().optional().or(z.literal("")),
  gameMode: z.string().min(1, "Game mode is required!"),
  status: statusEnum,
  metric: metricEnum,
  // Use z.number() (not z.coerce) so input/output types match for RHF + zodResolver.
  // z.coerce.number() infers input as `unknown`, which breaks useForm typing.
  firstXp: z.number().min(0, "1st place XP must be >= 0"),
  secondXp: z.number().min(0, "2nd place XP must be >= 0"),
  thirdXp: z.number().min(0, "3rd place XP must be >= 0"),
  duration: z.number().min(1, "Duration must be >= 1 sec"),
  intervalTime: z.number().min(1, "Interval time must be >= 1 sec"),
  /** JSON string in the form; parsed before submit */
  metaDataJson: z
    .string()
    .optional()
    .or(z.literal(""))
    .superRefine((val, ctx) => {
      if (!val || val.trim() === "") return;
      try {
        const parsed = JSON.parse(val) as unknown;
        if (
          parsed === null ||
          typeof parsed !== "object" ||
          Array.isArray(parsed)
        ) {
          ctx.addIssue({
            code: "custom",
            message: "metaData must be a JSON object",
          });
        }
      } catch {
        ctx.addIssue({
          code: "custom",
          message: "Invalid metaData JSON",
        });
      }
    }),
});

export type ChallengeFormType = z.infer<typeof ChallengeFormSchema>;

export const challengeDefaultValues: ChallengeFormType = {
  code: "",
  name: "",
  description: "",
  gameMode: "",
  status: ChallengeStatus.INACTIVE,
  metric: ChallengeMetric.HIGHEST_DRIFT_SCORE,
  firstXp: 0,
  secondXp: 0,
  thirdXp: 0,
  duration: 60,
  intervalTime: 300,
  metaDataJson: "{}",
};

const parseMetaData = (json?: string): Record<string, unknown> => {
  if (!json || json.trim() === "") return {};
  const parsed = JSON.parse(json) as unknown;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("metaData must be a JSON object");
  }
  return parsed as Record<string, unknown>;
};

export const toChallengePayload = (data: ChallengeFormType) => ({
  code: data.code.trim(),
  name: data.name.trim(),
  description: data.description?.trim() || undefined,
  gameMode: data.gameMode,
  status: data.status,
  metric: data.metric,
  firstXp: data.firstXp,
  secondXp: data.secondXp,
  thirdXp: data.thirdXp,
  duration: data.duration,
  intervalTime: data.intervalTime,
  metaData: parseMetaData(data.metaDataJson),
});
