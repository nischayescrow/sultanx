export interface QuestionsType {
  question_id: string;
  question: string;
  answer: string;
}

export interface FeedbackDocType {
  id: string;
  user_id: string;
  user_name: string;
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
