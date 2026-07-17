import * as z from "zod";

export const PlayerLevelStatusOptions = [
  { value: 0, label: "Not Active" },
  { value: 1, label: "Active" },
  { value: 2, label: "Deleted" },
] as const;

export const AddLevelSchema = z.object({
  level: z.coerce.number().min(1, "Level no. must be greater than 0!"),
  xpToLevel: z.coerce
    .number()
    .min(0, "XP to level no. must be greater or equal than 0!"),
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required!")
    .min(3, "Display name must have minimum 3 characters"),
  rewardId: z.string().min(1, "Reward id is required!"),
});

export type AddLevelSchemaType = z.infer<typeof AddLevelSchema>;

export const EditLevelSchema = z.object({
  level: z.coerce
    .number()
    .min(1, "Level no. must be greater than 0!")
    .optional(),
  xpToLevel: z.coerce
    .number()
    .min(0, "XP to level no. must be greater or equal than 0!")
    .optional(),
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required!")
    .min(3, "Display name must have minimum 3 characters")
    .optional(),
  rewardId: z.string().min(1, "Reward id is required!").optional(),
  status: z.coerce
    .number()
    .refine((val) => [0, 1, 2].includes(val), {
      message: "Status is required!",
    })
    .optional(),
});

export type EditLevelSchemaType = z.infer<typeof EditLevelSchema>;
