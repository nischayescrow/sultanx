import * as z from "zod";
import { ChallengeMetric, ChallengeStatus } from "../challenge.type";

export const ChallengeStatusOptions = [
  { value: ChallengeStatus.ACTIVE, label: "Active" },
  { value: ChallengeStatus.INACTIVE, label: "Inactive" },
] as const;

export const ChallengeMetricOptions = [
  { value: ChallengeMetric.HIGHEST_DRIFT_SCORE, label: "Highest Drift Score" },
  {
    value: ChallengeMetric.LONGEST_DRIFT_TIME_SEC,
    label: "Longest Drift (sec)",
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
  iconId: z.number().min(0, "Icon id must be >= 0"),
  winExp: z.number().min(0, "Win exp must be >= 0"),
  lossExp: z.number().min(0, "Loss exp must be >= 0"),
  drawExp: z.number().min(0, "Draw exp must be >= 0"),
  maxXpPerMatch: z.number().min(0, "Max XP per match must be >= 0"),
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
  iconId: 0,
  winExp: 0,
  lossExp: 0,
  drawExp: 0,
  maxXpPerMatch: 0,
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
  iconId: data.iconId,
  winExp: data.winExp,
  lossExp: data.lossExp,
  drawExp: data.drawExp,
  maxXpPerMatch: data.maxXpPerMatch,
  metaData: parseMetaData(data.metaDataJson),
});
