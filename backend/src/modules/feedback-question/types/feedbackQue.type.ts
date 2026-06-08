import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { FeedabackQuestionTypes } from '../schemas/feedbackQue.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface FeedbackQuePayload {
  question: LocalizedTextType;
  question_type: FeedabackQuestionTypes;
  options: Record<number, LocalizedTextType>;
  isActive?: boolean;
}

export interface FeedbackQueDoc {
  id: string;
  question: LocalizedTextType;
  question_type: FeedabackQuestionTypes;
  options: Record<number, LocalizedTextType>;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackQueLocalDoc {
  id: string;
  question: string;
  question_type: FeedabackQuestionTypes;
  options?: Record<number, string>;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
