import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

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
  @IsBoolean()
  updateRequired: boolean;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => UnderMaintenanceDto)
  underMaintenance: UnderMaintenanceDto;
}
