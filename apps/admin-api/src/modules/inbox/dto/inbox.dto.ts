import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsMongoId,
  IsString,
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

/** NEW-13: the staff title, shown in place of the fixed one. */
class NoticeTitleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  en: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  ar: string;
}

/**
 * An admin or compensation notice (Notifications R17), Inbox only.
 * NEW-13 (fix 28): editable title, text only (no deeplink), reason required;
 * the send is logged in the audit log (ADM-39).
 */
export class SendAdminNoticeDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsMongoId({ each: true })
  userIds: string[];

  @ValidateNested()
  @Type(() => NoticeTitleDto)
  title: NoticeTitleDto;

  @ValidateNested()
  @Type(() => NoticeTextDto)
  text: NoticeTextDto;

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason: string;
}
