import * as z from "zod";

export const PlayerRankStatusOptions = [
  { value: 0, label: "Not Active" },
  { value: 1, label: "Active" },
  { value: 2, label: "Deleted" },
] as const;

export const AddRankSchema = z.object({
  rank: z.coerce.number().min(1, "Rank must be greater than 0!"),
  xpToRank: z.coerce.number().min(0, "XP to Rank is required!"),
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required!")
    .min(3, "Display name must have minimum 3 characters"),
  rewardId: z.string().min(1, "Reward id is required!"),
});

export type AddRankSchemaType = z.infer<typeof AddRankSchema>;

export const EditRankSchema = z.object({
  rank: z.coerce.number().min(1, "Rank no. is required!").optional(),
  xpToRank: z.coerce.number().min(0, "XP to Rank is required!").optional(),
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

export type EditRankSchemaType = z.infer<typeof EditRankSchema>;
