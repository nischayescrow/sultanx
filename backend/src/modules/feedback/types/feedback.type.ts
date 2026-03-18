import { FeedbackDocument } from '../schemas/feedback.schema';

export type FeedbackDocType = Partial<FeedbackDocument> & { id: string };
