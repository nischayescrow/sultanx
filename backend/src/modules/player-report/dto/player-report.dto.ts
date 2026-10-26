import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
} from '../schemas/player-report.schema';

/** `POST /reports` (SOC-10a). */
export class CreateReportDto {
  @Matches(/^\d{10}$/, { message: 'player_id must be a 10-digit Player ID' })
  player_id: string;

  @IsEnum(ReportReason)
  reason: ReportReason;

  @IsEnum(ReportSurface)
  surface: ReportSurface;
}

/** `GET /reports/admin` (ADM-18a). */
export class ReportCaseQueryDto {
  @IsOptional()
  @IsEnum(ReportCaseStatus)
  status?: ReportCaseStatus;

  @IsOptional()
  @IsEnum(ReportReason)
  reason?: ReportReason;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** `POST /reports/admin/:caseId/dismiss` (ADM-18b). */
export class DismissReportCaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
