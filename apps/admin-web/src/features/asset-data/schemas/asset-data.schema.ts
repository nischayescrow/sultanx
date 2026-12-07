import * as z from "zod";

export const AssetType = [
  "character",
  "name_card",
  "name_frame",
  "photo",
  "photo_frame",
  "player_title",
  "aura",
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
  "royal",
] as const;

export const PlateTier = [
  "ultra_rare",
  "rare",
  "mid",
  "mass",
  "earned",
] as const;

export const PlateDistribution = [
  "auction",
  "drop",
  "fixed",
  "gameplay",
  "auction_or_drop",
] as const;

export const PlateOwnershipModel = ["seasonal_lease", "permanent"] as const;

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

const optionalMinOneIntSchema = (label: string) =>
  z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? undefined : val),
    z.coerce
      .number()
      .int(`${label} must be a whole number!`)
      .min(1, `${label} must be 1 or greater!`)
      .optional(),
  );

const optionalEnumSchema = (values: readonly [string, ...string[]], label: string) =>
  z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? undefined : val),
    z.enum(values, { message: `Invalid ${label}!` }).optional(),
  );

const optionalTrimmedStringSchema = z.preprocess(
  (val) => {
    if (val === "" || val === null || val === undefined) return undefined;
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed || undefined;
    }
    return val;
  },
  z.string().optional(),
);

const metaDataSchema = z
  .object({
    parentAssetId: optionalNonNegIntSchema("Parent asset ID"),
    plateTier: optionalEnumSchema(PlateTier, "plate tier"),
    plateDistribution: optionalEnumSchema(PlateDistribution, "plate distribution"),
    plateOwnershipModel: optionalEnumSchema(
      PlateOwnershipModel,
      "plate ownership model",
    ),
    displayNumber: optionalTrimmedStringSchema,
    globalSupply: optionalMinOneIntSchema("Global supply"),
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

export const emptyAssetMetaData = {
  parentAssetId: undefined as number | undefined,
  plateTier: "" as string,
  plateDistribution: "" as string,
  plateOwnershipModel: "" as string,
  displayNumber: "",
  globalSupply: undefined as number | undefined,
};

export const toAssetDataPayload = (
  data: AddAssetDataSchemaType | EditAssetDataSchemaType,
) => {
  const payload: Record<string, unknown> = { ...data };

  if (data.metaData) {
    const metaData: Record<string, unknown> = {};
    if (
      data.metaData.parentAssetId !== undefined &&
      data.metaData.parentAssetId !== null &&
      !Number.isNaN(Number(data.metaData.parentAssetId))
    ) {
      metaData.parentAssetId = Number(data.metaData.parentAssetId);
    }
    if (data.metaData.plateTier) {
      metaData.plateTier = data.metaData.plateTier;
    }
    if (data.metaData.plateDistribution) {
      metaData.plateDistribution = data.metaData.plateDistribution;
    }
    if (data.metaData.plateOwnershipModel) {
      metaData.plateOwnershipModel = data.metaData.plateOwnershipModel;
    }
    if (data.metaData.displayNumber) {
      metaData.displayNumber = data.metaData.displayNumber;
    }
    if (
      data.metaData.globalSupply !== undefined &&
      data.metaData.globalSupply !== null &&
      !Number.isNaN(Number(data.metaData.globalSupply))
    ) {
      metaData.globalSupply = Number(data.metaData.globalSupply);
    }
    // Never send metaData: {} — backend treated that as "clear metaData".
    if (Object.keys(metaData).length > 0) {
      payload.metaData = metaData;
    } else {
      delete payload.metaData;
    }
  }

  return payload;
};
