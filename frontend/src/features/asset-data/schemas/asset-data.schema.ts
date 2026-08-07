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
  "number_plate_number",
  "car_model",
  "car_skin",
  "decal",
  "rim",
  "drift_trail",
  "engine_sound",
  "horn_sound",
  "emote",
  "post_match_stamp",
  "companion",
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

const optionalNonNegIntSchema = (label: string) =>
  z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? undefined : val),
    z.coerce
      .number()
      .int(`${label} must be a whole number!`)
      .min(0, `${label} must be 0 or greater!`)
      .optional(),
  );

const metaDataSchema = z
  .object({
    parentAssetId: optionalNonNegIntSchema("Parent asset ID"),
    defaultSkinAssetId: optionalNonNegIntSchema("Default skin asset ID"),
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
    const metaData: { parentAssetId?: number; defaultSkinAssetId?: number } =
      {};
    if (
      data.metaData.parentAssetId !== undefined &&
      data.metaData.parentAssetId !== null &&
      !Number.isNaN(Number(data.metaData.parentAssetId))
    ) {
      metaData.parentAssetId = Number(data.metaData.parentAssetId);
    }
    if (
      data.metaData.defaultSkinAssetId !== undefined &&
      data.metaData.defaultSkinAssetId !== null &&
      !Number.isNaN(Number(data.metaData.defaultSkinAssetId))
    ) {
      metaData.defaultSkinAssetId = Number(data.metaData.defaultSkinAssetId);
    }
    payload.metaData =
      Object.keys(metaData).length > 0 ? metaData : {};
  }

  return payload;
};
