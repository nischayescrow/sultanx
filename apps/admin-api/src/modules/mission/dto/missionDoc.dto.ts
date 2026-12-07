import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { PartialType } from '@nestjs/mapped-types';
import { Types } from 'mongoose';
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from '../types/mission.type';

export class CreateMissionDocDto {
  missionId: number;
  seasonId: number;
  type: MissionType;
  week?: number | null;
  day?: number | null;
  taskType: MissionTaskType;
  mode: MissionMode;
  matchType: MissionMatchType;
  target: number;
  missionText: LocalizedText;
  rewardId: string | Types.ObjectId;
  difficulty?: MissionDifficulty;
  isActive?: boolean;
}

export class UpdateMissionDocDto extends PartialType(CreateMissionDocDto) {}
