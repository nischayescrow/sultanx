import * as z from "zod";
import {
  CarGrabConfigStatus,
  CarGrabStackSource,
} from "../car-grab-config.type";

export const CarGrabConfigStatusOptions = [
  { value: CarGrabConfigStatus.ACTIVE, label: "Active" },
  { value: CarGrabConfigStatus.INACTIVE, label: "Inactive" },
] as const;

export const CarGrabStackSourceOptions = [
  { value: CarGrabStackSource.GAME_DATA, label: "Game Data" },
  { value: CarGrabStackSource.STORE, label: "Store" },
] as const;

const statusEnum = z.enum(
  Object.values(CarGrabConfigStatus) as [string, ...string[]],
);

const sourceEnum = z.enum(
  Object.values(CarGrabStackSource) as [string, ...string[]],
);

const stackEntrySchema = z.object({
  source: sourceEnum,
  sourceId: z.string().trim().min(1, "Source id is required!"),
});

export const CarGrabConfigFormSchema = z.object({
  gameMode: z.string().min(1, "Game mode is required!"),
  configVersion: z.number().int().min(1, "Config version must be at least 1"),
  status: statusEnum,
  minPlayers: z.number().min(0, "Min players must be >= 0"),
  everyNthChallenge: z.number().min(0, "Every Nth challenge must be >= 0"),
  announcementLeadSeconds: z
    .number()
    .min(0, "Announcement lead seconds must be >= 0"),
  previousWinnerDelaySeconds: z
    .number()
    .min(0, "Previous winner delay seconds must be >= 0"),
  announcementText: z.string().optional().or(z.literal("")),
  stack: z.array(stackEntrySchema),
});

export type CarGrabConfigFormType = z.infer<typeof CarGrabConfigFormSchema>;

export const carGrabConfigDefaultValues: CarGrabConfigFormType = {
  gameMode: "",
  configVersion: 1,
  status: CarGrabConfigStatus.INACTIVE,
  minPlayers: 0,
  everyNthChallenge: 0,
  announcementLeadSeconds: 0,
  previousWinnerDelaySeconds: 0,
  announcementText: "",
  stack: [],
};

export const toCarGrabConfigPayload = (data: CarGrabConfigFormType) => ({
  gameMode: data.gameMode,
  configVersion: data.configVersion,
  status: data.status,
  minPlayers: data.minPlayers,
  everyNthChallenge: data.everyNthChallenge,
  announcementLeadSeconds: data.announcementLeadSeconds,
  previousWinnerDelaySeconds: data.previousWinnerDelaySeconds,
  announcementText: data.announcementText?.trim() || "",
  stack: data.stack.map((entry) => ({
    source: entry.source,
    sourceId: entry.sourceId.trim(),
  })),
});
