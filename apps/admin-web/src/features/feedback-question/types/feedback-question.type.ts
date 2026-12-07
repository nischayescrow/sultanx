import type { LocalizedTextType } from "../../../types/common.type";

export interface FeedbackQueDoc {
  id: string;
  question: string;
  questionType: number;
  options?: Record<number, string>;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface FeedbackQueFullDoc {
  id: string;
  question: LocalizedTextType;
  questionType: number;
  options?: Record<number, LocalizedTextType>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
