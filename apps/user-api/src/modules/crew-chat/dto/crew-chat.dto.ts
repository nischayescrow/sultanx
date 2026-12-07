import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Longest Crew Chat message, in characters as Captains see them. */
export const CREW_CHAT_MAX_LENGTH = 200;

/**
 * Raw cap before the character count: one keyboard emoji can be up to ~16
 * UTF-16 units (skin tone, ZWJ family, flag tag sequence) but counts as 1.
 */
export const CREW_CHAT_MAX_RAW = CREW_CHAT_MAX_LENGTH * 16;

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

/**
 * Message length in characters as shown (grapheme clusters): a keyboard emoji
 * with a skin tone, a ZWJ family or a flag counts as one.
 */
export function crewChatLength(text: string): number {
  return Array.from(graphemes.segment(text)).length;
}

/**
 * `crew:chat:send` / POST /crew-chat/messages: text only, with the device
 * keyboard's regular emoji (Chat System #3, #14: no Stickers in Crew Chat).
 */
export class CrewChatSendDto {
  @IsOptional()
  @IsString()
  // Room for surrounding spaces and multi-unit emoji; the trimmed text is
  // counted with crewChatLength.
  @MaxLength(CREW_CHAT_MAX_RAW)
  text?: string;

  /**
   * Stickers were removed from Crew Chat (Chat System #3, #10, #14). The field
   * is still read so an older client gets the NO_STICKERS refusal, not a
   * generic validation error.
   */
  @IsOptional()
  @IsString()
  @MaxLength(32)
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
