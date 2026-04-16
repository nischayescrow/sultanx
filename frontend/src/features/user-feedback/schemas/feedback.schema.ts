import * as z from "zod";

// Add question schema
export const AddFeedbackSchema = z.object({
  user_id: z.string().trim().min(1, "User id is required!"),
  rating: z.number().min(0, "User id is required!"),
  description: z.string().trim().optional(),
  questions: z.array(
    z.object({
      question_id: z.string().trim().min(1, "Question Id is required!"),
      question: z.string().trim().min(1, "Question is required!"),
      answer: z.string().trim().min(1, "Answer is required!"),
    }),
  ),
});

export type AddFeedbackSchemaType = z.infer<typeof AddFeedbackSchema>;

// Edit question schema
export const EditFeedbackSchema = z.object({
  user_id: z.string().trim().min(1, "User id is required!").optional(),
  rating: z.number().min(0, "User id is required!").optional(),
  description: z.string().trim().optional().optional(),
  questions: z
    .array(
      z.object({
        question_id: z.string().trim().min(1, "Question Id is required!"),
        question: z.string().trim().min(1, "Question is required!"),
        answer: z.string().trim().min(1, "Answer is required!"),
      }),
    )
    .optional(),
});

export type EditFeedbackSchemaType = z.infer<typeof EditFeedbackSchema>;
