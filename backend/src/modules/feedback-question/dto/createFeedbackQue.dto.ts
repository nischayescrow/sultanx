import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateFeedbackQuestionDto {
  @IsNotEmpty()
  @IsString()
  question: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateFeedbackQuestionDto extends PartialType(
  CreateFeedbackQuestionDto,
) {}
