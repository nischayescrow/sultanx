import * as z from "zod";

const TODAY = new Date();
TODAY.setHours(0, 0, 0, 0);

export const RewardDaySchema = z.object({
  date: z.coerce.date().min(TODAY, "Reward Date can not be past date!"),
  reward_type: z.coerce.number().refine((val) => [0, 1, 2].includes(val), {
    error: "Reward type is require!",
  }),
  item_id: z.string().trim().nullable().optional(),
  amount: z.coerce.number().min(1, "Amount is required!"),
});

export type RewardDaySchemaType = z.infer<typeof RewardDaySchema>;

// Add Mode schema
export const AddRewardSchema = z
  .object({
    isActive: z.boolean(),
    displayName: z.string().trim().min(1, "Cycle Name is required!"),
    startDate: z.date().min(TODAY, "Start date can not be past date!"),
    endDate: z.date().min(TODAY, "End date can not be past date!"),
    rewards: z.array(RewardDaySchema).optional(),
  })
  .superRefine((values, ctx) => {
    if (new Date(values.endDate) <= new Date(values.startDate)) {
      console.log("yesssss");
      ctx.addIssue({
        code: "custom",
        message: "End date can not earlier then Start date!",
        path: ["endDate"],
      });
    }
  });

export type AddRewardSchemaType = z.infer<typeof AddRewardSchema>;

// Edit user schema
export const EditRewardSchema = z
  .object({
    isActive: z.boolean().optional(),
    displayName: z.string().trim().min(1, "Cycle Name is required!").optional(),
    startDate: z.coerce
      .date()
      .min(TODAY, "Start date can not be past date!")
      .optional(),
    endDate: z.coerce
      .date()
      .min(TODAY, "End date can not be past date!")
      .optional(),
    rewards: z.array(RewardDaySchema).optional(),
  })
  .superRefine((values, ctx) => {
    if (
      values.startDate &&
      values.endDate &&
      values.endDate <= values.startDate
    ) {
      ctx.addIssue({
        code: "custom",
        message: "End date can not earlier then Start date!",
        path: ["endDate"],
      });
    }

    if (values.rewards) {
      console.log("values.rewards: ", values.rewards);
      let dupIndex: number[] = [];

      const isDuplicateExist = values.rewards.some((doc, inx) => {
        const filtered = values.rewards?.reduce<number[]>((acc, d, dInx) => {
          const date1 = new Date(d.date);
          date1.setHours(0, 0, 0, 0);
          const date2 = new Date(doc.date);
          date1.setHours(0, 0, 0, 0);

          if (date1.getTime() === date2.getTime() && inx !== dInx) {
            acc.push(inx);
          }
          return acc;
        }, []);

        if (filtered && filtered.length > 0) {
          dupIndex = filtered;
          return true;
        } else return false;
      });

      if (isDuplicateExist && dupIndex) {
        dupIndex.map((n) => {
          ctx.addIssue({
            code: "custom",
            message: "Date alreay exist in List!",
            path: [`rewards.${n}.date`],
          });
        });
      }
    }
  });

export type EditRewardSchemaType = z.infer<typeof EditRewardSchema>;
