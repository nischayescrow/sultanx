import * as z from "zod";

// Add Mode schema
export const AddAchmSchema = z.object({
  name: z.string().min(1, "Achievement name is required!"),
  game_mode: z.string().nullable().optional(),
  requiredTask: z.string().min(1, "Achievement name is required!"),
  requiredAmount: z.coerce
    .number()
    .min(0, "XP to level no. must be greater or equal than 0!"),
  reward_id: z.string().min(1, "Reward id is required!"),
});

export type AddAchmSchemaType = z.infer<typeof AddAchmSchema>;

// Edit user schema
export const EditAchmSchema = z.object({
  name: z.string().optional(),
  game_mode: z.string().nullable().optional(),
  requiredTask: z.string().optional(),
  requiredAmount: z.coerce.number().optional(),
  reward_id: z.string().min(1, "Reward id is required!").optional(),
});

export type EditAchmSchemaType = z.infer<typeof EditAchmSchema>;
