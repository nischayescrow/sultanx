import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateLocalizedTextDto {
  @IsNotEmpty()
  @IsString()
  en: string;

  @IsOptional()
  @IsString()
  ar?: string;
}
