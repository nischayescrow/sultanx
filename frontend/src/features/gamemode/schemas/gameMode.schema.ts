import * as z from "zod";

export const AddModeSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Mode name is required!")
    .min(3, "Mode name must have minimum 3 characters")
    .max(20, "Mode name must have maximum 20 characters"),
  identity: z
    .string()
    .trim()
    .min(1, "Identity is required!")
    .min(3, "Identity must have minimum 3 characters"),
  purpose: z
    .string()
    .trim()
    .min(1, "Purpose is required!")
    .min(3, "Purpose must have minimum 3 characters"),
  map: z.string().trim().optional(),
  players: z.coerce
    .number()
    .min(1, "Players is required!")
    .max(5, "Maximum 5 Players allowed"),
  sessionTime: z.coerce
    .number()
    .min(1, "Session time is required!")
    .max(240, "Session time cannot exceed 240 minutes"),
});

export type AddModeSchemaType = z.infer<typeof AddModeSchema>;

export const EditModeSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Mode name is required!")
    .min(3, "Mode name must have minimum 3 characters")
    .max(20, "Mode name must have maximum 20 characters")
    .optional(),
  identity: z
    .string()
    .trim()
    .min(1, "Identity is required!")
    .min(3, "Identity must have minimum 3 characters")
    .optional(),
  purpose: z
    .string()
    .trim()
    .min(1, "Purpose is required!")
    .min(3, "Purpose must have minimum 3 characters")
    .optional(),
  map: z.string().trim().optional(),
  players: z.coerce
    .number()
    .min(1, "Players is required!")
    .max(5, "Maximum 5 Players allowed")
    .optional(),
  sessionTime: z.coerce
    .number()
    .min(1, "Session time is required!")
    .max(240, "Session time cannot exceed 240 minutes")
    .optional(),
  status: z.coerce
    .number()
    .refine((val) => [0, 1, 2].includes(val), "Invalid status")
    .optional(),
});

export type EditModeSchemaType = z.infer<typeof EditModeSchema>;
