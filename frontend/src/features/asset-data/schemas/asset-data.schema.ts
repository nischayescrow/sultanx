import * as z from "zod";

export const AssetType = [
  "character",
  "name_card",
  "name_frame",
  "photo",
  "photo_frame",
  "player_title",
  "aura",
  "badge",
  "exhaust_fx",
  "neon_underglow",
  "number_plate_decoration",
  "number_plate_number",
  "car_model",
  "car_skin",
  "decal",
  "decal_pack",
  "rim",
  "drift_trail",
  "engine_sound_pack",
  "horn_sound",
  "tire_smoke",
  "emote_2d",
  "post_match_stamp",
  "companion",
  "sticker_pack",
  "combo",
  "currency",
  "xp",
] as const;

export const AssetRarity = [
  "common",
  "rare",
  "epic",
  "legendary",
  "mythic",
  "royal",
] as const;

export const CurrencyType = {
  COIN: 0,
  TICKET: 1,
} as const;

export const CurrencyTypeOptions = [
  { value: CurrencyType.COIN, label: "Coin" },
  { value: CurrencyType.TICKET, label: "Ticket" },
];

const assetTypeSchema = z
  .string()
  .trim()
  .min(1, "Asset type is required!")
  .refine((val) => AssetType.includes(val as (typeof AssetType)[number]), {
    message: "Invalid asset type!",
  });

const assetIdSchema = z.coerce
  .number()
  .int("Asset ID must be a whole number!")
  .min(0, "Asset ID must be 0 or greater!");

const currencyTypeSchema = z.coerce
  .number()
  .refine(
    (val) =>
      Object.values(CurrencyType).includes(
        val as (typeof CurrencyType)[keyof typeof CurrencyType],
      ),
    {
      message: "Invalid currency type!",
    },
  );

const metaDataSchema = z
  .object({
    carRefId: z.string().trim().optional().or(z.literal("")),
    carAssetRefId: z.string().trim().optional().or(z.literal("")),
  })
  .optional();

const validateCurrencyType = (
  data: { assetType: string; currencyType?: number },
  ctx: z.RefinementCtx,
) => {
  if (data.assetType === "currency" && data.currencyType === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Currency type is required for currency assets!",
      path: ["currencyType"],
    });
  }
  if (data.assetType !== "currency" && data.currencyType !== undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Currency type is only allowed for currency assets!",
      path: ["currencyType"],
    });
  }
};

const raritySchema = z
  .string()
  .trim()
  .transform((val) => val || undefined)
  .refine(
    (val) => !val || AssetRarity.includes(val as (typeof AssetRarity)[number]),
    {
      message: "Invalid asset rarity!",
    },
  )
  .optional();

export const AddAssetDataSchema = z
  .object({
    assetName: z.string().trim().min(1, "Asset name is required!"),
    assetType: assetTypeSchema,
    assetId: assetIdSchema,
    currencyType: currencyTypeSchema.optional(),
    rarity: raritySchema,
    description: z.string().trim().optional(),
    metaData: metaDataSchema,
  })
  .superRefine(validateCurrencyType);

export type AddAssetDataSchemaType = z.infer<typeof AddAssetDataSchema>;

export const EditAssetDataSchema = z
  .object({
    assetName: z.string().trim().min(1, "Asset name is required!").optional(),
    assetType: assetTypeSchema.optional(),
    assetId: assetIdSchema.optional(),
    currencyType: currencyTypeSchema.optional(),
    rarity: raritySchema,
    description: z.string().trim().optional(),
    metaData: metaDataSchema,
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) =>
    validateCurrencyType(
      data as { assetType: string; currencyType?: number },
      ctx,
    ),
  );

export type EditAssetDataSchemaType = z.infer<typeof EditAssetDataSchema>;

export const toAssetDataPayload = (
  data: AddAssetDataSchemaType | EditAssetDataSchemaType,
) => {
  const payload: Record<string, unknown> = { ...data };

  if (data.metaData) {
    const metaData: { carRefId?: string; carAssetRefId?: string } = {};
    if (data.metaData.carRefId?.trim()) {
      metaData.carRefId = data.metaData.carRefId.trim();
    }
    if (data.metaData.carAssetRefId?.trim()) {
      metaData.carAssetRefId = data.metaData.carAssetRefId.trim();
    }
    payload.metaData =
      Object.keys(metaData).length > 0 ? metaData : {};
  }

  return payload;
};
