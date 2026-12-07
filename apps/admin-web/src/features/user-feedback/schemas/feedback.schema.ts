import * as z from "zod";

export const AddFeedbackSchema = z.object({
  userId: z.string().trim().min(1, "User id is required!"),
  rating: z.number().min(0, "Rating is required!"),
  description: z.string().trim().optional(),
  questions: z.array(
    z.object({
      questionId: z.string().trim().min(1, "Question Id is required!"),
      question: z.string().trim().min(1, "Question is required!"),
      answer: z.string().trim().min(1, "Answer is required!"),
    }),
  ),
});

export type AddFeedbackSchemaType = z.infer<typeof AddFeedbackSchema>;

export const EditFeedbackSchema = z.object({
  userId: z.string().trim().min(1, "User id is required!").optional(),
  rating: z.number().min(0, "Rating is required!").optional(),
  description: z.string().trim().optional(),
  questions: z
    .array(
      z.object({
        questionId: z.string().trim().min(1, "Question Id is required!"),
        question: z.string().trim().min(1, "Question is required!"),
        answer: z.string().trim().min(1, "Answer is required!"),
      }),
    )
    .optional(),
});

export type EditFeedbackSchemaType = z.infer<typeof EditFeedbackSchema>;
