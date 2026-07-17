import * as z from "zod";
import { SetUTCAtStart } from "../../../utils/helperFunctions";

const TODAY = new Date();
TODAY.setUTCHours(0, 0, 0, 0);

export const BumperRewardSchema = z.object({
  bumperRewardIds: z.array(
    z.string().trim().min(1, "Bumper Reward ID is required!"),
  ),
  bmpTitleText: z
    .string()
    .trim()
    .min(1, "Bumper Reward title ID is required!"),
  bmpAmtText: z
    .string()
    .trim()
    .min(1, "Bumper Reward Reward amount text is required!"),
});

export type BumperRewardSchemaType = z.infer<typeof BumperRewardSchema>;

export const RewardDaySchema = z.object({
  date: z.coerce.date(),
  rewardIds: z
    .array(z.string().trim().min(1, "Reward ID is required!"))
    .min(1, "At least one reward ID is required"),
  rewardTitleText: z.string().trim().min(1, "Reward title ID is required!"),
  rewardAmtText: z.string().trim().min(1, "Reward amount text is required!"),
  bumperReward: BumperRewardSchema.optional(),
});

export type RewardDaySchemaType = z.infer<typeof RewardDaySchema>;

const refineRewardsCycleLength = (
  rewards: RewardDaySchemaType[] | undefined,
  ctx: z.RefinementCtx,
) => {
  if (!rewards) return;

  if (rewards.length < 7 || rewards.length % 7 !== 0) {
    ctx.addIssue({
      code: "custom",
      message:
        "Rewards must be a full 7-day cycle (7, 14, 21, … days). Add or remove rows to complete the cycle.",
      path: ["rewards", "root"],
    });
  }
};

// Add Mode schema
export const AddRewardSchema = z
  .object({
    isActive: z.boolean(),
    displayName: z.string().trim().min(1, "Cycle Name is required!"),
    startDate: z.date(),
    endDate: z.date().min(TODAY, "End date can not be past date!"),
    rewards: z.array(RewardDaySchema),
  })
  .superRefine((values, ctx) => {
    refineRewardsCycleLength(values.rewards, ctx);

    //Check if endDate is before startDate
    if (new Date(values.endDate) <= new Date(values.startDate)) {
      ctx.addIssue({
        code: "custom",
        message: "End date can not earlier then Start date!",
        path: ["endDate"],
      });
    }

    //Check if there are any dubplicate reward dates
    if (values.rewards) {
      const rewardArr = values.rewards;
      let dupIndex: number[] = [];

      const isDuplicateExist = rewardArr.some((doc, inx) => {
        const filtered = rewardArr.reduce<number[]>((acc, d, dInx) => {
          const date1 = new Date(d.date);
          const date2 = new Date(doc.date);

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

      if (isDuplicateExist && dupIndex.length > 0) {
        dupIndex.map((n) => {
          ctx.addIssue({
            code: "custom",
            message: "Date alreay exist in List!",
            path: [`rewards.${n}.date`],
          });
        });
      }
    }

    //Check if any reward day outside startDate and endDate range
    if (values.rewards && values.startDate && values.endDate) {
      const isExist = values.rewards.findIndex(
        (doc) =>
          new Date(doc.date).getTime() < new Date(values.startDate).getTime() ||
          new Date(doc.date).getTime() > new Date(values.endDate).getTime(),
      );

      if (isExist !== -1) {
        ctx.addIssue({
          code: "custom",
          message: "Reward date is outside range!",
          path: [`rewards.${isExist}.date`],
        });
      }
    }
  });

export type AddRewardSchemaType = z.infer<typeof AddRewardSchema>;

// Edit user schema
export const EditRewardSchema = z
  .object({
    isActive: z.boolean().optional(),
    displayName: z.string().trim().min(1, "Cycle Name is required!").optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    rewards: z.array(RewardDaySchema).optional(),
  })
  .superRefine((values, ctx) => {
    refineRewardsCycleLength(values.rewards, ctx);

    //Check if endDate is before startDate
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

    //Check if there are any dubplicate reward dates
    if (values.rewards) {
      const rewardArr = values.rewards;
      let dupIndex: number[] = [];

      const isDuplicateExist = rewardArr.some((doc, inx) => {
        const filtered = rewardArr.reduce<number[]>((acc, d, dInx) => {
          const date1 = new Date(d.date);
          const date2 = new Date(doc.date);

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

      if (isDuplicateExist && dupIndex.length > 0) {
        dupIndex.map((n) => {
          ctx.addIssue({
            code: "custom",
            message: "Date alreay exist in List!",
            path: [`rewards.${n}.date`],
          });
        });
      }
    }

    //Check if any reward day outside startDate and endDate range
    if (values.rewards && values.startDate && values.endDate) {
      const start = new Date(values.startDate);
      const end = new Date(values.endDate);

      const isExist = values.rewards.findIndex((doc) => {
        return (
          SetUTCAtStart(doc.date).getTime() < SetUTCAtStart(start).getTime() ||
          SetUTCAtStart(doc.date).getTime() > SetUTCAtStart(end).getTime()
        );
      });

      if (isExist !== -1) {
        ctx.addIssue({
          code: "custom",
          message: "Reward date is outside range!",
          path: [`rewards.${isExist}.date`],
        });
      }
    }
  });

export type EditRewardSchemaType = z.infer<typeof EditRewardSchema>;
