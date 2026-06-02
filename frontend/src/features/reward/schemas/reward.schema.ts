import * as z from "zod";

const TODAY = new Date();
TODAY.setUTCHours(0, 0, 0, 0);

export const RewardCurrType = ["coin", "ticket", "xp"];

// Add Mode schema
export const AddMainRewardSchema = z.object({
  reward_type: z.number().refine((val) => [0, 1].includes(val), {
    error: "Reward type is required!",
  }),
  item_id: z.string().trim().optional(),
  currency_name: z.string().trim().optional(),
  currency_type: z.string().optional(),
  image_no: z.coerce.number(),
  quantity: z.coerce.number().min(1, "Quanity is required!"),
  isConsumable: z.boolean(),
  isTradable: z.boolean(),
  expiresAt: z
    .date()
    .min(TODAY, { error: "Expiry date can not be in past." })
    .nullable()
    .optional(),
});

export type AddMainRewardSchemaType = z.infer<typeof AddMainRewardSchema>;

// Edit user schema
export const EditMainRewardSchema = z
  .object({
    reward_type: z.number().refine((val) => [0, 1].includes(val), {
      error: "Reward type is required!",
    }),
    item_id: z.string().trim().optional(),
    currency_name: z.string().trim().optional(),
    currency_type: z.string().optional(),
    image_no: z.coerce.number().optional(),
    quantity: z.coerce.number().min(1, "Quanity is required!"),
    isConsumable: z.boolean(),
    isTradable: z.boolean(),
    expiresAt: z
      .date()
      .min(TODAY, { error: "Expiry date can not be in past." })
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.reward_type === 0) {
      if (!val.item_id || val.item_id.length < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["item_id"],
          message: "Item Id is required!",
        });
      }
    }

    if (val.reward_type === 1) {
      if (!val.currency_name || val.currency_name.length < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["currency_name"],
          message: "Currency name is required!",
        });
      }

      if (
        val.currency_type === undefined ||
        (val.currency_type && !RewardCurrType.includes(val.currency_type))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["currency_type"],
          message: "Currency type is must be from coin,ticket!",
        });
      }
    }
  });

export type EditMainRewardSchemaType = z.infer<typeof EditMainRewardSchema>;
