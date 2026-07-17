import * as z from "zod";
import {
  AchievementStatus,
  RequiredTask,
} from "../achievement.type";

export const RequiredTaskOptions = Object.values(RequiredTask).map((value) => ({
  value,
  label: value,
}));

export const AchievementStatusOptions = [
  { value: AchievementStatus.INACTIVE, label: "Inactive" },
  { value: AchievementStatus.ACTIVE, label: "Active" },
] as const;

const requiredTaskEnum = z.enum(
  Object.values(RequiredTask) as [string, ...string[]],
);

export const AddAchmSchema = z.object({
  name: z.string().min(1, "Achievement name is required!"),
  gameMode: z.string().nullable().optional(),
  requiredTask: requiredTaskEnum,
  requiredAmount: z.coerce
    .number()
    .min(1, "Required amount must be greater than 0!"),
  rewardId: z.string().min(1, "Reward id is required!"),
});

export type AddAchmSchemaType = z.infer<typeof AddAchmSchema>;

export const EditAchmSchema = z.object({
  name: z.string().min(1, "Achievement name is required!").optional(),
  gameMode: z.string().nullable().optional(),
  requiredTask: requiredTaskEnum.optional(),
  requiredAmount: z.coerce
    .number()
    .min(1, "Required amount must be greater than 0!")
    .optional(),
  rewardId: z.string().min(1, "Reward id is required!").optional(),
  status: z.coerce
    .number()
    .refine((val) => [0, 1].includes(val), "Invalid status")
    .optional(),
});

export type EditAchmSchemaType = z.infer<typeof EditAchmSchema>;

/** Empty gameMode string → null for backend IsMongoId / IsOptional */
export const toAchmPayload = <T extends { gameMode?: string | null }>(
  data: T,
): T => ({
  ...data,
  gameMode: data.gameMode ? data.gameMode : null,
});
