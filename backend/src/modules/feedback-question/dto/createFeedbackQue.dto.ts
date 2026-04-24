import { PartialType } from '@nestjs/mapped-types';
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
  @IsEnum(FeedabackQuestionTypes)
  question_type: number;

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
