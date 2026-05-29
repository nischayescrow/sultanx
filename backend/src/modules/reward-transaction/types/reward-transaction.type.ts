import { Types } from 'mongoose';
import { RewardTrnxDocument } from '../schemas/reward-transaction.schema';

export type RewardTrnxDocType = Omit<RewardTrnxDocument, 'id' | '__v'>;
