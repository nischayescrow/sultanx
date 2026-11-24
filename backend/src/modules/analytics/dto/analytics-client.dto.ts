import { IsEnum, IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { DevicePlatform } from '@/modules/user/schemas/user.schema';
import { UA_SOURCES, type UaSource } from '../schemas/analytics-user.schema';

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
  @IsIn(UA_SOURCES)
  ua_source?: UaSource;
}
