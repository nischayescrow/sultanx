import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

class NoticeTextDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  en: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  ar: string;
}

/** An admin or compensation notice (Notifications R17), Inbox only. */
export class SendAdminNoticeDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsMongoId({ each: true })
  userIds: string[];

  @ValidateNested()
  @Type(() => NoticeTextDto)
  text: NoticeTextDto;

  /** In-game route the message opens, e.g. sultanx://store. */
  @IsOptional()
  @Matches(/^sultanx:\/\/[a-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/, {
    message: 'deeplink must be a sultanx:// route',
  })
  @MaxLength(200)
  deeplink?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
