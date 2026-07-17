import * as z from "zod";
import { GameDataSource } from "../game-data.type";

const TODAY = new Date();
TODAY.setUTCHours(0, 0, 0, 0);

export const GameDataSourceOptions = [
  { value: GameDataSource.DEFAULT_SYSTEM, label: "Default" },
  { value: GameDataSource.STORE_SYSTEM, label: "Store" },
  { value: GameDataSource.REWARD_SYSTEM, label: "Reward" },
] as const;

const sourceSchema = z.coerce.number().refine(
  (val) =>
    [
      GameDataSource.DEFAULT_SYSTEM,
      GameDataSource.STORE_SYSTEM,
      GameDataSource.REWARD_SYSTEM,
    ].includes(val as 0 | 1 | 2),
  { message: "Source is required!" },
);

const metaDataSchema = z
  .object({
    carRefId: z.string().trim().optional().or(z.literal("")),
    carAssetRefId: z.string().trim().optional().or(z.literal("")),
    decalAssetIds: z.string().trim().optional().or(z.literal("")),
  })
  .optional();

export const AddGameDataSchema = z.object({
  source: sourceSchema,
  assetRefId: z.string().trim().min(1, "Asset ref id is required!"),
  quantity: z.coerce.number().min(1, "Quantity is required!"),
  isConsumable: z.boolean(),
  isTradable: z.boolean(),
  expiresAt: z
    .date()
    .min(TODAY, { message: "Expiry date can not be in past." })
    .nullable()
    .optional(),
  metaData: metaDataSchema,
});

export type AddGameDataSchemaType = z.infer<typeof AddGameDataSchema>;

export const EditGameDataSchema = z.object({
  source: sourceSchema,
  assetRefId: z.string().trim().min(1, "Asset ref id is required!"),
  quantity: z.coerce.number().min(1, "Quantity is required!"),
  isConsumable: z.boolean(),
  isTradable: z.boolean(),
  expiresAt: z
    .date()
    .min(TODAY, { message: "Expiry date can not be in past." })
    .nullable()
    .optional(),
  metaData: metaDataSchema,
  isActive: z.boolean().optional(),
});

export type EditGameDataSchemaType = z.infer<typeof EditGameDataSchema>;

export const toGameDataPayload = (
  data: AddGameDataSchemaType | EditGameDataSchemaType,
) => {
  const metaData: {
    carRefId?: string;
    carAssetRefId?: string;
    decalAssetIds?: string[];
  } = {};

  if (data.metaData?.carRefId?.trim()) {
    metaData.carRefId = data.metaData.carRefId.trim();
  }
  if (data.metaData?.carAssetRefId?.trim()) {
    metaData.carAssetRefId = data.metaData.carAssetRefId.trim();
  }
  if (data.metaData?.decalAssetIds?.trim()) {
    metaData.decalAssetIds = data.metaData.decalAssetIds
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
  }

  const payload: Record<string, unknown> = {
    source: data.source,
    assetRefId: data.assetRefId.trim(),
    quantity: data.quantity,
    isConsumable: data.isConsumable,
    isTradable: data.isTradable,
  };

  if (data.expiresAt) {
    const expires = new Date(data.expiresAt);
    expires.setUTCHours(0, 0, 0, 0);
    payload.expiresAt = expires.toISOString();
  }

  if (Object.keys(metaData).length > 0) {
    payload.metaData = metaData;
  }

  if ("isActive" in data && data.isActive !== undefined) {
    payload.isActive = data.isActive;
  }

  return payload;
};
