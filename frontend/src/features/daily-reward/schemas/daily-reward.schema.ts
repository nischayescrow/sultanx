import * as z from "zod";

export const RewardDaySchema = z.object({
  day: z.coerce
    .number()
    .min(1, "Reward Day must be greater than 0!")
    .max(7, "Reward Day must be smaller than 7!"),
  reward_type: z.coerce.number().refine((val) => [0, 1, 2].includes(val), {
    error: "Reward type is require!",
  }),
  item_id: z.string().trim().nullable(),
  amount: z.coerce.number().min(1, "Amount is required!"),
  isSpecial: z.boolean().refine((val) => [true, false].includes(val), {
    error: "Is special is required!",
  }),
});

// Add Mode schema
export const AddRewardSchema = z.object({
  isActive: z.boolean().refine((val) => [true, false].includes(val), {
    error: "Is Active is required!",
  }),
  version: z.string().trim().min(1, "Version is required!"),
  day1: RewardDaySchema,
  day2: RewardDaySchema,
  day3: RewardDaySchema,
  day4: RewardDaySchema,
  day5: RewardDaySchema,
  day6: RewardDaySchema,
  day7: RewardDaySchema,
});

export type AddRewardSchemaType = z.infer<typeof AddRewardSchema>;

// Edit user schema
export const EditRewardSchema = z.object({
  isActive: z
    .boolean()
    .refine((val) => [true, false].includes(val), {
      error: "Is Active is required!",
    })
    .optional(),
  version: z.string().trim().min(1, "Version is required!").optional(),
  day1: RewardDaySchema.optional(),
  day2: RewardDaySchema.optional(),
  day3: RewardDaySchema.optional(),
  day4: RewardDaySchema.optional(),
  day5: RewardDaySchema.optional(),
  day6: RewardDaySchema.optional(),
  day7: RewardDaySchema.optional(),
});

export type EditRewardSchemaType = z.infer<typeof EditRewardSchema>;
