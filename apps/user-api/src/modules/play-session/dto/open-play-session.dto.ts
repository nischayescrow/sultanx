import { IsEnum } from 'class-validator';
import { SessionZoneDto } from '@/modules/notif/dto/notif.dto';
import { PlaySessionOpenReason } from '../types/play-session.types';

/**
 * `POST /play-sessions`. The server decides session timing from its own
 * clock, so device timestamps are refused (400). The optional device time
 * zone (`tz_name`, `tz_offset_min`) is stored for local-time pushes
 * (Notifications Architecture "Timezone store", M07).
 */
export class OpenPlaySessionDto extends SessionZoneDto {
  @IsEnum(PlaySessionOpenReason)
  reason: PlaySessionOpenReason;
}
