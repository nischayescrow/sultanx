import * as z from "zod";

export const CarStatusOptions = [
  { value: 0, label: "Not Active" },
  { value: 1, label: "Active" },
  { value: 2, label: "Deleted" },
] as const;

export const AddCarSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Car name is required!")
    .min(3, "Car name must have minimum 3 characters"),
  topSpeed: z.coerce.number().min(1, "Top speed must be greater than 0!"),
  breaking: z.coerce.number().min(1, "Breaking must be greater than 0!"),
  fuel: z.coerce.number().min(1, "Fuel must be greater than 0!"),
  unlockedAtLevel: z.coerce
    .number()
    .min(0, "Unlocked at level must be greater than or equal to 0!"),
  assetId: z.coerce.number().min(1, "Asset id is required!"),
});

export type AddCarSchemaType = z.infer<typeof AddCarSchema>;

export const EditCarSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Car name is required!")
    .min(3, "Car name must have minimum 3 characters")
    .optional(),
  topSpeed: z.coerce
    .number()
    .min(1, "Top speed must be greater than 0!")
    .optional(),
  breaking: z.coerce
    .number()
    .min(1, "Breaking must be greater than 0!")
    .optional(),
  fuel: z.coerce.number().min(1, "Fuel must be greater than 0!").optional(),
  unlockedAtLevel: z.coerce
    .number()
    .min(0, "Unlocked at level must be greater than or equal to 0!")
    .optional(),
  assetId: z.coerce.number().min(1, "Asset id is required!").optional(),
  status: z.coerce
    .number()
    .refine((val) => [0, 1, 2].includes(val), {
      message: "Status is required!",
    })
    .optional(),
});

export type EditCarSchemaType = z.infer<typeof EditCarSchema>;
