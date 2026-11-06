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
  lastName: z.string().trim().optional(),
  accStatus: z
    .number()
    .refine((val) => [0, 1].includes(val))
    .optional(),
  // Users → Block on an active Captain needs a reason category (Customer Support rule 17).
  ban_reason: z.enum(["harassment", "offensive_profile", "cheating"]).optional(),
  ban_note: z
    .string()
    .trim()
    .max(1000, "Note must have maximum 1000 characters")
    .optional(),
});

export type EditUserSchemaType = z.infer<typeof EditUserSchema>;
