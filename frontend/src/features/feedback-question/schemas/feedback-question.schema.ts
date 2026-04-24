import * as z from "zod";

// Add question schema
export const AddQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!"),
  question_type: z.coerce.number().min(0, "Question type is required!"),
  options: z
    .record(z.coerce.number(), z.string().min(1, "Option text is required!"))
    .optional(),
});

export type AddQuestionSchemaType = z.infer<typeof AddQuestionSchema>;

// Edit question schema
export const EditQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!").optional(),
  question_type: z.coerce
    .number()
    .min(0, "Question type is required!")
    .optional(),
  options: z
    .record(z.coerce.number(), z.string().min(1, "Option text is required!"))
    .optional(),
  isActive: z.boolean().optional(),
});

export type EditQuestionSchemaType = z.infer<typeof EditQuestionSchema>;
