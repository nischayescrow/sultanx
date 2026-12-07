import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** Review verdict; the password is checked here and never sent to the game. */
export class AbVerdictDto {
  @IsIn(['approve', 'reject'])
  decision: 'approve' | 'reject';

  @IsString()
  @MaxLength(1000)
  comment: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsString()
  @MaxLength(128)
  password: string;
}
