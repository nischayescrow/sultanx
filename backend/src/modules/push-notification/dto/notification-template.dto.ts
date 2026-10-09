import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Language } from '@/types/common.type';

const NT_ID = /^NT-\d{3}$/;
const VARIANT = /^[A-Z]$/;
const HTTPS_URL = /^https:\/\/\S+$/i;

export class TemplateContentDto {
  @IsEnum(Language)
  locale: Language;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  body: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  cta: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  deepLink?: string;

  @IsOptional()
  @ValidateIf((_, value) => typeof value === 'string' && value.trim().length > 0)
  @IsString()
  @MaxLength(1000)
  @Matches(HTTPS_URL, { message: 'Image link must be a public https URL' })
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  tone?: string;
}

export class CreateNotificationTemplateDto {
  @Matches(NT_ID, { message: 'Choose a notification type from the catalog' })
  ntId: string;

  @IsOptional()
  @Matches(VARIANT, { message: 'Variant must be a single letter' })
  variant?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => TemplateContentDto)
  locales: TemplateContentDto[];
}

export class CreateTemplateVersionDto extends TemplateContentDto {
  @Matches(NT_ID, { message: 'Choose a notification type from the catalog' })
  ntId: string;

  @Matches(VARIANT, { message: 'Variant must be a single letter' })
  variant: string;
}

export class SubmitTemplateDto {
  @Matches(NT_ID, { message: 'Choose a notification type from the catalog' })
  ntId: string;

  @Matches(VARIANT, { message: 'Variant must be a single letter' })
  variant: string;
}
