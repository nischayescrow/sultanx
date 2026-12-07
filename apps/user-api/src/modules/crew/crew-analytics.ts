import type { ServerAnalyticsService } from '../analytics/server-analytics.service';
import type { CrewSocialAction } from '../analytics/types/analytics-event.types';

/**
 * EV-025 `social_event` for a crew change (Ashish 2026-12-03 Crew #6): the
 * server sends it when the change happens, also for a Captain who is offline.
 * `userId` is the Captain the change happened to. Never throws.
 */
export function trackCrewSocial(
  analytics: ServerAnalyticsService | undefined,
  userId: string,
  action: CrewSocialAction,
  crewId: string,
): void {
  analytics?.emit({
    name: 'social_event',
    userId,
    params: { action, crew_id: crewId },
  });
}
