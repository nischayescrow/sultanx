import { IsInt, Min } from 'class-validator';

/** Body of `POST /missions/claim` (P0.2.7.4): `{ missionId }`, a whole number. */
export class ClaimMissionDto {
  @IsInt()
  @Min(0)
  missionId: number;
}
