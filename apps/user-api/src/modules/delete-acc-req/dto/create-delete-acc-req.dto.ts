import { PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DeleteAccReqStatus } from '../schema/delete-acc-req.schema';

export class CreateDeleteAccReqDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  deleteAt: Date;

  @IsOptional()
  @IsEnum(DeleteAccReqStatus)
  status?: DeleteAccReqStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  requestedAt?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  deletedAt?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  cancelledAt?: Date;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  completedSteps?: string[];

  @IsOptional()
  @IsNumber()
  attempts?: number;

  @IsOptional()
  @IsString()
  lastError?: string | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  lastAttemptAt?: Date | null;

  @IsOptional()
  @IsBoolean()
  boardUnhide?: boolean | null;
}

export class UpdateDeleteAccReqDto extends PartialType(CreateDeleteAccReqDto) {}
