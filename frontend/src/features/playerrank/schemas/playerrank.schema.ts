import * as z from "zod";

// Add Mode schema
export const AddRankSchema = z.object({
  rank: z.coerce.number().min(0, "Rank is required!"),
  xpToRank: z.coerce.number().min(0, "XP to Rank is required!"),
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required!")
    .min(3, "Display name must have minimum 3 characters"),
  reward_id: z.string().min(1, "Reward id is required!"),
});

export type AddRankSchemaType = z.infer<typeof AddRankSchema>;

// Edit user schema
export const EditRankSchema = z.object({
  rank: z.coerce.number().min(0, "Rank no. is required!").optional(),
  xpToRank: z.coerce.number().min(0, "XP to Rank is required!").optional(),
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required!")
    .min(3, "Display name must have minimum 3 characters")
    .optional(),
  reward_id: z.string().optional(),
  status: z.coerce
    .number()
    .refine((val) => [0, 1, 2].includes(val))
    .optional(),
});

export type EditRankSchemaType = z.infer<typeof EditRankSchema>;
