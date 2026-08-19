import {
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
} from 'class-validator';

/** Per-challenge result for FreeToPlay score calculation (future settle field). */
export class ChallengeResultDto {
  @IsNotEmpty()
  @IsString()
  challenge_code: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  challenge_position: number;
}
