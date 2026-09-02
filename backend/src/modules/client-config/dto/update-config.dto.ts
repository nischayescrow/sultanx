import { PartialType } from '@nestjs/mapped-types';
import { UnderMaintenanceDto } from './create-config.dto';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateUnderMaintenanceDto extends PartialType(
  UnderMaintenanceDto,
) {}

export class UpdateClientConfigDto {
  @IsOptional()
  @IsNumber()
  clientBuildVersion?: number;

  @IsOptional()
  @IsBoolean()
  updateRequired?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateUnderMaintenanceDto)
  underMaintenance?: UpdateUnderMaintenanceDto;
}
