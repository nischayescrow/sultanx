import { IsEnum } from 'class-validator';
import { PlaySessionOpenReason } from '../types/play-session.types';

/**
 * `POST /play-sessions`. Only the reason is accepted: the server decides
 * session timing from its own clock, so device timestamps are refused (400).
 */
export class OpenPlaySessionDto {
  @IsEnum(PlaySessionOpenReason)
  reason: PlaySessionOpenReason;
}
