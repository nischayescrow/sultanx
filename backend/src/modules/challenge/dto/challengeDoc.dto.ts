import { PartialType } from '@nestjs/mapped-types';
import { Types } from 'mongoose';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import {
  ChallengeMetric,
  ChallengeStatus,
} from '../schemas/challenge.schema';

export class CreateChallengeDocDto {
  code: string;
  name: LocalizedText;
  description?: LocalizedText | null;
  gameMode: Types.ObjectId | string;
  status: ChallengeStatus;
  metric: ChallengeMetric;
  iconId: number;
  winExp: number;
  lossExp: number;
  drawExp: number;
  maxXpPerMatch: number;
  metaData?: Record<string, any>;
}

export class UpdateChallengeDocDto extends PartialType(CreateChallengeDocDto) {}
