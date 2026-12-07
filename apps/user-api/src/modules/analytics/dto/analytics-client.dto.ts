import {
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { DevicePlatform } from '@/modules/user/schemas/user.schema';
import { UA_SOURCE_RE, type UaSource } from '../schemas/analytics-user.schema';

/**
 * `POST /analytics/client` (M25): the Firebase `app_instance_id` of this
 * install + its platform, sent at login / session start (Nischay Q9), and the
 * install attribution once after first open. Nothing else: no money values,
 * no device identifiers, no names.
 */
export class AnalyticsClientDto {
  /** Firebase Analytics app instance ID (32 hex chars on Android). */
  @IsString()
  @Matches(/^[A-Za-z0-9-]{16,64}$/)
  app_instance_id: string;

  @IsEnum(DevicePlatform)
  platform: DevicePlatform;

  /** Set once: later reports with another value are ignored. */
  @IsOptional()
  @IsString()
  @Matches(UA_SOURCE_RE)
  ua_source?: UaSource;

  /**
   * The raw Play install referrer `utm_source`, sent once after first open
   * (iOS sends `organic`). The server maps it (`analytics_attribution`) and
   * stores only the mapped `ua_source`, set once; the raw value is not kept.
   */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  utm_source?: string;
}
