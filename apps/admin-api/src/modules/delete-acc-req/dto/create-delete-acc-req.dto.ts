import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
} from 'class-validator';
import { DeleteAccReqStatus } from '../schemas/delete-acc-req.schema';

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
}

export class UpdateDeleteAccReqDto extends PartialType(CreateDeleteAccReqDto) {}
