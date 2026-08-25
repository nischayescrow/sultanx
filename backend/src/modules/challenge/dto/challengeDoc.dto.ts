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
  firstXp: number;
  secondXp: number;
  thirdXp: number;
  duration: number;
  intervalTime: number;
  metaData?: Record<string, any>;
}

export class UpdateChallengeDocDto extends PartialType(CreateChallengeDocDto) {}
