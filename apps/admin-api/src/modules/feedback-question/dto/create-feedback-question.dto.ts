import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import { FeedabackQuestionTypes } from '../schemas/feedbackQue.schema';

export class CreateFeedbackQuestionDto {
  @IsNotEmpty()
  @IsString()
  question: string;

  @IsNotEmpty()
  @Type(() => Number)
  @IsEnum(FeedabackQuestionTypes)
  questionType: number;

  @IsOptional()
  @IsObject()
  options?: Record<number, string>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateFeedbackQuestionDto extends PartialType(
  CreateFeedbackQuestionDto,
) {}
