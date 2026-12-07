import { IsOptional, IsString } from 'class-validator';

export class UserFieldsQueryDto {
  /** Comma-separated user response keys, e.g. `level,totalCoins,rank_text`. */
  @IsOptional()
  @IsString()
  fields?: string;
}
