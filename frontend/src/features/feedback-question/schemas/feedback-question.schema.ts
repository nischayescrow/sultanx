import * as z from "zod";

export const AddQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!"),
  questionType: z.coerce
    .number()
    .refine((val) => [0, 1, 2].includes(val), "Question type is required!"),
  options: z
    .record(z.coerce.number(), z.string().min(1, "Option text is required!"))
    .optional(),
});

export type AddQuestionSchemaType = z.infer<typeof AddQuestionSchema>;

export const EditQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question is required!").optional(),
  questionType: z.coerce
    .number()
    .refine((val) => [0, 1, 2].includes(val), "Question type is required!")
    .optional(),
  options: z
    .record(z.coerce.number(), z.string().min(1, "Option text is required!"))
    .optional(),
  isActive: z.boolean().optional(),
});

export type EditQuestionSchemaType = z.infer<typeof EditQuestionSchema>;
