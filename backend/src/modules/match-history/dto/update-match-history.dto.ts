import { PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MatchStatus } from '../schemas/match-history.schema';
import { CreateMatchHistoryDto } from './create-match-history.dto';

export class UpdateMatchHistoryDto extends PartialType(CreateMatchHistoryDto) {}
