import * as z from "zod";

// Add question schema
export const AddQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!"),
  question_type: z.coerce.number(),
  options: z.record(z.coerce.number(), z.string()).optional(),
});

export type AddQuestionSchemaType = z.infer<typeof AddQuestionSchema>;

// Edit question schema
export const EditQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!").optional(),
  question_type: z.coerce.number().optional(),
  options: z.record(z.coerce.number(), z.string()).optional(),
  isActive: z.boolean().optional(),
});

export type EditQuestionSchemaType = z.infer<typeof EditQuestionSchema>;
