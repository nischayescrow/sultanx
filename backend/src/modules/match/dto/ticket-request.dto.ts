import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ULID_PATTERN } from '@/common/ids/ulid';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import {
  MATCH_MODES,
  MATCH_ROOM_KINDS,
  type MatchMode,
  type MatchRoomKind,
} from '../types/match.types';

/**
 * Contract `TicketRequest` (`POST /matches/tickets`). Unknown fields are
 * rejected by the global ValidationPipe; the cross-field rules (`allOf`)
 * are checked by {@link ticketRequestErrors}.
 */
export class TicketRequestDto {
  /** Idempotency key: the same id returns the same ticket. */
  @IsUUID()
  request_id: string;

  @IsIn(MATCH_MODES)
  mode: MatchMode;

  @IsIn(MATCH_ROOM_KINDS)
  room_kind: MatchRoomKind;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  fusion_session?: string;

  /** 4-digit Room ID, custom rooms only (H-#28). */
  @IsOptional()
  @Matches(/^[1-9][0-9]{3}$/)
  room_code?: string;

  @Matches(ULID_PATTERN)
  play_session_id: string;

  /** Physics bounds only; scoring ignores the car. */
  @IsOptional()
  @Matches(/^CAR-[0-9]{3}$/)
  car_instance_id?: string;

  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  client_build: number;
}

/** The contract's `allOf` rules; empty when the request is consistent. */
export function ticketRequestErrors(body: TicketRequestDto): string[] {
  const errors: string[] = [];
  if (body.mode === GameModeCode.TRAINING && body.room_kind !== 'solo') {
    errors.push('training requires room_kind solo');
  }
  if (body.room_kind === 'solo') {
    if (body.mode !== GameModeCode.TRAINING)
      errors.push('room_kind solo is training only');
  } else if (!body.fusion_session) {
    errors.push('fusion_session is required');
  }
  if (body.room_kind === 'custom' && !body.room_code) {
    errors.push('room_code is required for custom rooms');
  }
  return errors;
}
