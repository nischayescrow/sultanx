import * as z from "zod";

export const CarStatusOptions = [
  { value: 0, label: "Not Active" },
  { value: 1, label: "Active" },
] as const;

const EquippedDecalSchema = z.object({
  decalAssetId: z.coerce.number().min(0),
  location: z.coerce.number().min(0),
  radius: z.coerce.number().min(0),
  angle: z.coerce.number(),
});

export const AddCarSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Car name is required!")
    .min(3, "Car name must have minimum 3 characters"),
  assetId: z.coerce.number().min(1, "Asset id is required!"),
  defaultDecalPlacement: z.array(EquippedDecalSchema).optional().default([]),
});

export type AddCarSchemaType = z.infer<typeof AddCarSchema>;

export const EditCarSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Car name is required!")
    .min(3, "Car name must have minimum 3 characters")
    .optional(),
  assetId: z.coerce.number().min(1, "Asset id is required!").optional(),
  status: z.coerce
    .number()
    .refine((val) => [0, 1].includes(val), {
      message: "Status is required!",
    })
    .optional(),
  defaultDecalPlacement: z.array(EquippedDecalSchema).optional(),
});

export type EditCarSchemaType = z.infer<typeof EditCarSchema>;
