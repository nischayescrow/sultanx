import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ReportCaseStatus,
  CASE_REASONS,
  CREW_REPORT_CHOICES,
  ReportReason,
  type CaseReason,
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

  /**
   * BF34b NEW-2 (Ashish 2026-11-30 #1): the match the report is about, sent
   * from the match surfaces (Match players, Post-match). A Cheating report
   * with a match counts toward the ranked-activation exploit % when both
   * Captains played that match. Optional; older clients send nothing.
   */
  @IsOptional()
  @IsMongoId({ message: 'match_id must be a match id' })
  match_id?: string;
}

/**
 * `POST /reports/crew` (M21 round 2, SOC-14c; Crew System R18). The crew id
 * is the one the crew calls use (`GET /crew/:id`); the reasons are the SOC-14c
 * rows (Harassment · Offensive Crew name · Impersonation · Spam / advertising ·
 * Cheating).
 */
export class CreateCrewReportDto {
  @IsMongoId({ message: 'crew_id must be a crew id' })
  crew_id: string;

  @IsIn(CREW_REPORT_CHOICES)
  reason: CaseReason;
}

/** `GET /reports/admin` (ADM-18a). */
export class ReportCaseQueryDto {
  @IsOptional()
  @IsEnum(ReportCaseStatus)
  status?: ReportCaseStatus;

  @IsOptional()
  @IsIn([...CASE_REASONS])
  reason?: CaseReason;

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
