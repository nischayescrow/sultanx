import { IsString, Matches } from 'class-validator';

/** `POST /analytics/exposure` (BF26): the experiment only, never a variant. */
export class AbExposureDto {
  @IsString()
  @Matches(/^EX-\d{3}$/)
  exp_id: string;
}
