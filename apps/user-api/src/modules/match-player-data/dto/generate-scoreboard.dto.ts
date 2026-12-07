import { IsNotEmpty, IsNumber, IsString, Min } from 'class-validator';

/** Per-challenge result for FreeToPlay score / achievement calculation. */
export class ChallengeResultDto {
  @IsNotEmpty()
  @IsString()
  challenge_code: string;

  @IsNotEmpty()
  @IsNumber()
  challenge_position: number;
}
