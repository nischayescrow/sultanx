import type { LocalizedTextType } from "../../../types/common.type";

export interface FeedbackQueDoc {
  id: string;
  question: string;
  question_type: number;
  options: Record<number, string>;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface FeedbackQueFullDoc {
  id: string;
  question: LocalizedTextType;
  question_type: number;
  options: Record<number, LocalizedTextType>;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
