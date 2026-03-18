import { PartialType } from '@nestjs/mapped-types';
import { CreateFeedbackDto } from './create-feedback.dto';
import { IsBoolean, IsOptional } from 'class-validator';

export class UpdateFeedbackDto extends PartialType(CreateFeedbackDto) {
  @IsOptional()
  @IsBoolean()
  isDeleted?: boolean;
}
