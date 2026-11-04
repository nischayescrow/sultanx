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

/**
 * Emoji stickers: the game's 12 animated emojis, ids 0–11, the same set and
 * ids as the in-match Emoji panel (Chat System R24, R26). Every Captain has
 * all 12 (Kanak, 2026-11-04: Crew Chat uses the existing animated stickers
 * until the STK roster and Garage wheel exist).
 */
export const CREW_CHAT_EMOJI_ID = /^(\d|1[01])$/;

/** `crew:chat:send`: text, one emoji sticker (0–11) or one equipped sticker. */
export class CrewChatSendDto {
  @IsOptional()
  @IsString()
  // Room for surrounding spaces; the trimmed text is checked against the limit.
  @MaxLength(CREW_CHAT_MAX_LENGTH * 2)
  text?: string;

  @IsOptional()
  @Matches(/^(STK-\d{3}|\d|1[01])$/, {
    message: 'sticker must be an emoji id 0-11 or an STK-### code',
  })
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
