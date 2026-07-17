import * as z from "zod";

// Edit user schema — matches UpdateUserDto (camelCase)
export const EditUserSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "First name is required!")
    .min(3, "First name must have minimum 3 characters")
    .max(20, "First name must have maximum 20 characters")
    .optional(),
  lastName: z
    .string()
    .trim()
    .min(1, "Last name is required!")
    .min(3, "Last name must have minimum 3 characters")
    .max(20, "Last name must have maximum 20 characters")
    .optional(),
  accStatus: z
    .number()
    .refine((val) => [0, 1, 2].includes(val))
    .optional(),
});

export type EditUserSchemaType = z.infer<typeof EditUserSchema>;
