import * as z from "zod";
import { NUMBER_REQUIRED } from "../../game-config/numberBox";

export const AddCrewSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Crew name is required!")
    .max(20, "Crew name must be at most 20 characters"),
  tag: z
    .string()
    .trim()
    .min(3, "Tag must be at least 3 characters")
    .max(4, "Tag must be at most 4 characters")
    .regex(/^[A-Za-z0-9]+$/, "Tag must be letters or numbers"),
  emblemId: z
    .number({ error: NUMBER_REQUIRED })
    .int("Emblem must be a whole number")
    .min(1, "Emblem must be greater than 0"),
  visibility: z.coerce
    .number()
    .refine((val) => [0, 1].includes(val), "Invalid visibility"),
  leaderPlayerId: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Leader player id must be 10 digits"),
});

export type AddCrewSchemaType = z.infer<typeof AddCrewSchema>;

export const EditCrewSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Crew name is required!")
    .max(20, "Crew name must be at most 20 characters"),
  tag: z
    .string()
    .trim()
    .min(3, "Tag must be at least 3 characters")
    .max(4, "Tag must be at most 4 characters")
    .regex(/^[A-Za-z0-9]+$/, "Tag must be letters or numbers"),
  emblemId: z
    .number({ error: NUMBER_REQUIRED })
    .int("Emblem must be a whole number")
    .min(1, "Emblem must be greater than 0"),
  visibility: z.coerce
    .number()
    .refine((val) => [0, 1].includes(val), "Invalid visibility"),
});

export type EditCrewSchemaType = z.infer<typeof EditCrewSchema>;
