import * as z from "zod";
import { NUMBER_REQUIRED } from "../../game-config/numberBox";

export const parseEmblemIds = (value: string): number[] | null => {
  const trimmed = value.trim();
  if (!trimmed) return [];

  const parts = trimmed
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const ids: number[] = [];

  for (const part of parts) {
    if (!/^[1-9]\d*$/.test(part)) return null;
    ids.push(Number(part));
  }

  return [...new Set(ids)];
};

const wholeNumber = (label: string, min: number, minMessage: string) =>
  z
    .number({ error: NUMBER_REQUIRED })
    .int(`${label} must be a whole number`)
    .min(min, minMessage);

export const CrewConfigFormSchema = z
  .object({
    status: z.enum(["active", "inactive"]),
    maxMembers: wholeNumber(
      "Max members",
      1,
      "Max members must be greater than 0",
    ),
    maxOfficers: wholeNumber(
      "Max officers",
      0,
      "Max officers cannot be negative",
    ),
    nameMinLength: wholeNumber(
      "Name min length",
      1,
      "Name min length must be greater than 0",
    ),
    nameMaxLength: wholeNumber(
      "Name max length",
      1,
      "Name max length must be greater than 0",
    ),
    tagMinLength: wholeNumber(
      "Tag min length",
      1,
      "Tag min length must be greater than 0",
    ),
    tagMaxLength: wholeNumber(
      "Tag max length",
      1,
      "Tag max length must be greater than 0",
    ),
    // Crew #5: GDD 5 / 30; ceilings match the admin API (CREW_LIMIT_MAX, 10× the GDD value).
    maxOpenJoinRequests: wholeNumber(
      "Open join requests per Captain",
      1,
      "Open join requests per Captain must be at least 1",
    ).max(50, "Open join requests per Captain can be at most 50"),
    maxInvitesPerCrewPerDay: wholeNumber(
      "Invites per crew per day",
      1,
      "Invites per crew per day must be at least 1",
    ).max(300, "Invites per crew per day can be at most 300"),
    emblemIds: z
      .string()
      .refine(
        (value) => parseEmblemIds(value) !== null,
        "Emblem ids must be whole numbers greater than 0, separated by commas",
      ),
  })
  .superRefine((data, ctx) => {
    if (data.nameMinLength > data.nameMaxLength) {
      ctx.addIssue({
        code: "custom",
        path: ["nameMaxLength"],
        message: "Name max length must be at least the min length",
      });
    }
    if (data.tagMinLength > data.tagMaxLength) {
      ctx.addIssue({
        code: "custom",
        path: ["tagMaxLength"],
        message: "Tag max length must be at least the min length",
      });
    }
    if (data.maxOfficers >= data.maxMembers) {
      ctx.addIssue({
        code: "custom",
        path: ["maxOfficers"],
        message: "Max officers must be less than max members",
      });
    }
  });

export type CrewConfigFormType = z.infer<typeof CrewConfigFormSchema>;
