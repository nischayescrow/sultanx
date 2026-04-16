export interface FeedbackQueDoc {
  id: string;
  question: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface EditFeedbackPayload {
  rating: number;
  description?: string;
  questions: Record<string, string>;
}
