import * as z from "zod";

export const CarStatusOptions = [
  { value: 0, label: "Not Active" },
  { value: 1, label: "Active" },
] as const;

export const DecalLocationOptions = [
  { value: 0, label: "Front" },
  { value: 1, label: "Rear" },
  { value: 2, label: "Left" },
  { value: 3, label: "Right" },
  { value: 4, label: "Top" },
] as const;

const DecalGeometrySchema = z.object({
  location: z.coerce
    .number()
    .refine((val) => [0, 1, 2, 3, 4].includes(val), {
      message: "Location is required!",
    }),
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
  defaultDecalGeometry: z.array(DecalGeometrySchema).optional().default([]),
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
  defaultDecalGeometry: z.array(DecalGeometrySchema).optional(),
});

export type EditCarSchemaType = z.infer<typeof EditCarSchema>;
