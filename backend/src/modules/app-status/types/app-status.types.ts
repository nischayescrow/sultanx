import type { MaintenancePhase } from '@/modules/config/app-status';

export const MAINTENANCE_STATUS_EVENT = 'maintenance:status';

/**
 * What happened, on the `maintenance:status` socket event:
 * - `scheduled`: a window was set or changed (banner + countdown);
 * - `warning`: T−5 min (APP-06a in the lobby, APP-06b in a race);
 * - `started`: the window began (APP-05 once the current match ends);
 * - `emergency`: immediate (APP-07, then APP-05);
 * - `ended` / `cancelled`: back to normal / the planned window was dropped.
 */
export type MaintenanceEvent =
  'scheduled' | 'warning' | 'started' | 'emergency' | 'ended' | 'cancelled';

/** Socket payload of `maintenance:status` (to every connected client). */
export interface MaintenanceStatusPayload {
  event: MaintenanceEvent;
  phase: MaintenancePhase;
  kind: 'scheduled' | 'emergency' | null;
  id: string | null;
  start_at: string | null;
  eta: string | null;
  /** Both languages: one broadcast reaches every player. */
  message: { en: string; ar: string } | null;
  warning_s: number;
  server_time: string;
}
