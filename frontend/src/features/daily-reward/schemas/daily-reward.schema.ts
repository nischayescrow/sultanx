import * as z from "zod";

// Add Mode schema
export const AddRewardSchema = z.object({
  day: z.coerce
    .number()
    .min(1, "Reward Day must be greater than 0!")
    .max(7, "Reward Day must be smaller than 7!"),
  amount: z.coerce.number().min(1, "Amount must be greater than 0!"),
  reward_type: z.string().trim().min(1, "Reward type required!"),
  isSpecial: z.boolean().refine((val) => [true, false].includes(val), {
    error: "Is special is required!",
  }),
});

export type AddRewardSchemaType = z.infer<typeof AddRewardSchema>;

// Edit user schema
export const EditRewardSchema = z.object({
  day: z.coerce
    .number()
    .min(1, "Reward Day must be greater than 0!")
    .max(7, "Reward Day must be smaller than 7!")
    .optional(),
  amount: z.coerce.number().min(1, "Amount must be greater than 0!").optional(),
  reward_type: z.string().trim().optional(),
  isSpecial: z.boolean().optional(),
});

export type EditRewardSchemaType = z.infer<typeof EditRewardSchema>;
