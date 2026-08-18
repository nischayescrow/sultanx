import * as z from "zod";
import { AchievementTaskKey } from "../achievement.type";

export const AchievementTaskKeyOptions = Object.values(AchievementTaskKey).map(
  (value) => ({
    value,
    label: value.replaceAll("_", " "),
  }),
);

const taskKeyEnum = z.enum(
  Object.values(AchievementTaskKey) as [string, ...string[]],
);

const tierSchema = z.object({
  tier: z.coerce.number().min(1, "Tier must be at least 1"),
  requiredAmount: z.coerce
    .number()
    .min(1, "Required amount must be greater than 0!"),
  requiredTask: z.string().min(1, "Required task is required!"),
  rewardId: z.string().min(1, "Reward id is required!"),
});

export const AddAchmSchema = z.object({
  taskKey: taskKeyEnum,
  name: z.string().min(1, "Achievement name is required!"),
  requiredTask: z.string().min(1, "Family required task is required!"),
  gameMode: z.string().min(1, "Game mode is required!"),
  tiers: z.array(tierSchema).min(1, "At least one tier is required!"),
});

export type AddAchmSchemaType = z.infer<typeof AddAchmSchema>;

export const EditAchmSchema = z.object({
  taskKey: taskKeyEnum.optional(),
  name: z.string().min(1, "Achievement name is required!").optional(),
  requiredTask: z
    .string()
    .min(1, "Family required task is required!")
    .optional(),
  gameMode: z.string().min(1, "Game mode is required!").optional(),
  tiers: z
    .array(tierSchema)
    .min(1, "At least one tier is required!")
    .optional(),
});

export type EditAchmSchemaType = z.infer<typeof EditAchmSchema>;

export const emptyTier = (): z.infer<typeof tierSchema> => ({
  tier: 1,
  requiredAmount: 1,
  requiredTask: "",
  rewardId: "",
});
