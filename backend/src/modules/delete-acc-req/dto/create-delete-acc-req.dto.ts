import { PartialType } from '@nestjs/mapped-types';
import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DeleteAccReqStatus } from '../schema/delete-acc-req.schema';

export class CreateDeleteAccReqDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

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
}

export class UpdateDeleteAccReqDto extends PartialType(CreateDeleteAccReqDto) {}
