import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { FeedabackQuestionTypes } from '../schemas/feedbackQue.schema';

export interface FeedbackQuestionFullDoc {
  id: string;
  question: LocalizedTextType;
  questionType: FeedabackQuestionTypes;
  options: Record<number, LocalizedTextType>;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackQuestionDoc {
  id: string;
  question: string;
  questionType: FeedabackQuestionTypes;
  options: Record<number, string>;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackQuestionFindAllResType {
  data: FeedbackQuestionDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface FeedbackQuestionPayload {
  question: LocalizedTextType;
  questionType: FeedabackQuestionTypes;
  options: Record<number, LocalizedTextType>;
  isActive?: boolean;
}
