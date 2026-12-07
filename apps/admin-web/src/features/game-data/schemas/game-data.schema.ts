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

const comboItemSchema = z.object({
  assetRefId: z.string().trim().min(1, "Combo asset ref id is required!"),
  quantity: z.coerce.number().min(1, "Combo quantity must be at least 1!"),
});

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
  comboItems: z.array(comboItemSchema).optional(),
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
  comboItems: z.array(comboItemSchema).optional(),
  isActive: z.boolean().optional(),
});

export type EditGameDataSchemaType = z.infer<typeof EditGameDataSchema>;

export const toGameDataPayload = (
  data: AddGameDataSchemaType | EditGameDataSchemaType,
) => {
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

  if (data.comboItems && data.comboItems.length > 0) {
    payload.comboItems = data.comboItems.map((item) => ({
      assetRefId: item.assetRefId.trim(),
      quantity: item.quantity,
    }));
  }

  if ("isActive" in data && data.isActive !== undefined) {
    payload.isActive = data.isActive;
  }

  return payload;
};
