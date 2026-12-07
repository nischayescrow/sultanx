import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Feedback } from '../schemas/feedback.schema';

export interface FeedbackQuestionItemFull {
  questionId: string;
  question: LocalizedTextType;
  answer: string | LocalizedTextType;
}

export interface FeedbackQuestionItem {
  questionId: string;
  question: string;
  answer: string;
}

export interface FeedbackFullDoc {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  description: string;
  questions: FeedbackQuestionItemFull[];
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackDoc {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  description: string;
  questions: FeedbackQuestionItem[];
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackFindAllResType {
  data: FeedbackDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface FeedbackFindByUserIdResType {
  data: FeedbackFullDoc[];
}

export type FeedbackPayload = Pick<
  Feedback,
  'rating' | 'description' | 'questions'
> & {
  userId: Feedback['userId'];
};
