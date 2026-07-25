import * as z from "zod";

const optionalNonNegativeNumber = z.preprocess(
  (val) => {
    if (val === "" || val === null || val === undefined) return undefined;
    return val;
  },
  z.coerce.number().min(0, "Must be 0 or greater!").optional(),
);

export const AddStoreSchema = z.object({
  gameDataId: z.string().trim().min(1, "Game data id is required!"),
  rcPrice: optionalNonNegativeNumber,
  rgPrice: optionalNonNegativeNumber,
  isFree: z.boolean().optional(),
  isLimited: z.boolean().optional(),
  discountPercent: optionalNonNegativeNumber,
  sortOrder: z.coerce.number().optional(),
  isActive: z.boolean().optional(),
});

export type AddStoreSchemaType = z.infer<typeof AddStoreSchema>;

export const EditStoreSchema = z.object({
  gameDataId: z.string().trim().min(1, "Game data id is required!").optional(),
  rcPrice: optionalNonNegativeNumber,
  rgPrice: optionalNonNegativeNumber,
  isFree: z.boolean().optional(),
  isLimited: z.boolean().optional(),
  discountPercent: optionalNonNegativeNumber,
  sortOrder: z.coerce.number().optional(),
  isActive: z.boolean().optional(),
});

export type EditStoreSchemaType = z.infer<typeof EditStoreSchema>;
