import { FeedabackQuestionTypes } from '../schemas/feedbackQue.schema';

export interface FeedbackQueDoc {
  id?: string;
  _id?: string;
  question: string;
  question_type: FeedabackQuestionTypes;
  options?: Record<number, string>;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
