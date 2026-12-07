import { MongoEntity } from '@/types/common.type';
import { Feedback, FeedbackDocument } from '../schemas/feedback.schema';

export interface QuestionsType {
  question_id: string;
  question: string;
  answer: string;
}

// export interface FeedbackDocType {
//   _id: string;
//   userId: string;
//   rating: number;
//   description: string;
//   questions: QuestionsType[];
//   createdAt: Date;
//   updatedAt: Date;
// }

export type FeedbackDocType = Omit<MongoEntity<Feedback>, 'questions'> & {
  questions: QuestionsType[];
};
