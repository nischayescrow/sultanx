import type { LocalizedTextType } from "../../../types/common.type";

export interface QuestionsType {
  questionId: string;
  question: string;
  answer: string;
}

export interface QuestionsFullType {
  questionId: string;
  question: LocalizedTextType;
  answer: string | LocalizedTextType;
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

/** find-by-id returns fully localized question/answer fields */
export interface FeedbackFullDocType {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  description: string;
  questions: QuestionsFullType[];
  createdAt: Date;
  updatedAt: Date;
}

export interface EditFeedbackPayload {
  rating: number;
  description?: string;
  questions: Record<string, string>;
}
