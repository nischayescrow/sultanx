import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { FeedabackQuestionTypes } from '../schemas/feedbackQue.schema';

export interface FeedbackQueDoc {
  id?: string;
  _id?: string;
  question: LocalizedTextType;
  question_type: FeedabackQuestionTypes;
  options?: Record<number, LocalizedTextType>;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface FeedbackQueResDoc {
  id?: string;
  _id?: string;
  question: string;
  question_type: FeedabackQuestionTypes;
  options?: Record<number, string>;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
