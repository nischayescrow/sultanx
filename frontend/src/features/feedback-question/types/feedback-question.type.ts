export interface FeedbackQueDoc {
  id: string;
  question: string;
  question_type: number;
  options: Record<number, string>;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
