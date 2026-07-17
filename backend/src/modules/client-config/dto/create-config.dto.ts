import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateRequired } from '../schemas/client-config.schema';

export class UnderMaintenanceDto {
  @IsNotEmpty()
  @IsBoolean()
  currentStatus: boolean;

  @IsNotEmpty()
  @IsBoolean()
  upcomingStatus: boolean;

  @IsNotEmpty()
  @IsString()
  message: string;
}

export class CreateClientConfigDto {
  @IsNotEmpty()
  @IsNumber()
  clientBuildVersion: number;

  @IsNotEmpty()
  @IsEnum(UpdateRequired)
  updateRequired: UpdateRequired;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => UnderMaintenanceDto)
  underMaintenance: UnderMaintenanceDto;
}
