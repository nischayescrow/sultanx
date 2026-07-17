export interface QuestionsType {
  questionId: string;
  question: string;
  answer: string;
}

export interface FeedbackDocType {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  description: string;
  questions: QuestionsType[];
  createdAt: Date;
  updatedAt: Date;
}

export interface EditFeedbackPayload {
  rating: number;
  description?: string;
  questions: Record<string, string>;
}
