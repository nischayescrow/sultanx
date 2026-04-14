import * as z from "zod";

// Add question schema
export const AddQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!"),
});

export type AddQuestionSchemaType = z.infer<typeof AddQuestionSchema>;

// Edit question schema
export const EditQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!").optional(),
  isActive: z.boolean().optional(),
});

export type EditQuestionSchemaType = z.infer<typeof EditQuestionSchema>;
