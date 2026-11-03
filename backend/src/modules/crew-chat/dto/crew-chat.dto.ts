import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Longest Crew Chat message, in characters. */
export const CREW_CHAT_MAX_LENGTH = 200;

/** `crew:chat:send`: text or one equipped sticker. */
export class CrewChatSendDto {
  @IsOptional()
  @IsString()
  // Room for surrounding spaces; the trimmed text is checked against the limit.
  @MaxLength(CREW_CHAT_MAX_LENGTH * 2)
  text?: string;

  @IsOptional()
  @Matches(/^STK-\d{3}$/, { message: 'sticker must be an STK-### code' })
  sticker?: string;

  /** Echoed in the ack so the client can match its pending bubble. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientId?: string;
}

/** GET /crew-chat/messages. */
export class CrewChatHistoryQueryDto {
  /** Return messages older than this (ISO time). Omit for the newest page. */
  @IsOptional()
  @IsDateString()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
