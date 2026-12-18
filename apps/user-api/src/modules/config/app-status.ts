import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import {
  effectiveBannerLeadS,
  type MaintenanceConfig,
} from './keys/maintenance.schema';
import { type LocalizedText, pickText } from './keys/localized-text';
import {
  MSV_GRACE_DAYS,
  type VersionPolicyConfig,
} from './keys/version-policy.schema';

/** Active sessions are warned about this long before a scheduled start (MV-R1). */
export const MAINTENANCE_WARNING_S = 300;

const DAY_MS = 86_400_000;

/**
 * - `none`: nothing planned, or a planned window more than 1 hour away
 *   (`banner_lead_s`, never above 3600: BF80).
 * - `scheduled`: a window is planned; show the banner and countdown.
 * - `warning`: less than 5 minutes to the start (APP-06a lobby / 06b race).
 * - `active`: maintenance is on (APP-05; APP-07 first for an emergency).
 */
export type MaintenancePhase = 'none' | 'scheduled' | 'warning' | 'active';

export interface MaintenanceState {
  phase: MaintenancePhase;
  kind: 'scheduled' | 'emergency' | null;
  /** Window id (ULID); null when nothing is planned. */
  id: string | null;
  start_at: string | null;
  eta: string | null;
  message: LocalizedText | null;
  /** When the advance banner starts (scheduled windows only). */
  banner_at: string | null;
}

/** Maintenance state at `at`. An emergency wins over a scheduled window. */
export function maintenanceStateAt(
  config: MaintenanceConfig,
  at: Date,
): MaintenanceState {
  if (config.emergency) {
    const e = config.emergency;
    return {
      phase: 'active',
      kind: 'emergency',
      id: e.id,
      start_at: e.started_at,
      eta: e.eta,
      message: e.message,
      banner_at: null,
    };
  }
  if (config.scheduled) {
    const s = config.scheduled;
    const startMs = Date.parse(s.start_at);
    const msToStart = startMs - at.getTime();
    // BF80: 1 hour before, never earlier; a saved null or larger value = 1 hour.
    const leadMs = effectiveBannerLeadS(config.banner_lead_s) * 1000;
    const phase: MaintenancePhase =
      msToStart <= 0
        ? 'active'
        : msToStart <= MAINTENANCE_WARNING_S * 1000
          ? 'warning'
          : msToStart <= leadMs
            ? 'scheduled'
            : 'none';
    return {
      phase,
      kind: 'scheduled',
      id: s.id,
      start_at: s.start_at,
      eta: s.eta,
      message: s.message,
      banner_at: new Date(startMs - leadMs).toISOString(),
    };
  }
  return {
    phase: 'none',
    kind: null,
    id: null,
    start_at: null,
    eta: null,
    message: null,
    banner_at: null,
  };
}

/** The message in `lang`; Arabic falls back to English while `ar` is empty. */
export function localizedMessage(
  message: LocalizedText | null,
  lang: Language,
): string | null {
  return pickText(message, lang);
}

/** Hard block below MSV (MV-R6, R11); soft nudge below recommended (MV-R7, R12). */
export function versionStatus(
  build: number,
  policy: VersionPolicyConfig,
): { update_required: boolean; update_recommended: boolean } {
  const updateRequired = policy.msv !== null && build < policy.msv;
  return {
    update_required: updateRequired,
    update_recommended:
      !updateRequired &&
      policy.recommended !== null &&
      build < policy.recommended,
  };
}

/**
 * MSV the 14-day rule asks for at `at` (MV-R10): the newest release whose
 * grace has passed, if it is above the current MSV. Null = no change.
 */
export function dueMsv(policy: VersionPolicyConfig, at: Date): number | null {
  let due: number | null = null;
  for (const release of policy.releases) {
    const graceEnds = Date.parse(release.released_at) + MSV_GRACE_DAYS * DAY_MS;
    if (graceEnds > at.getTime()) continue;
    if (due === null || release.build > due) due = release.build;
  }
  if (due === null || (policy.msv !== null && due <= policy.msv)) return null;
  return due;
}

/** Raises the MSV and keeps recommended/latest ≥ it (schema order rule). */
export function withMsv(
  policy: VersionPolicyConfig,
  msv: number,
): VersionPolicyConfig {
  return {
    ...policy,
    msv,
    recommended:
      policy.recommended === null ? null : Math.max(policy.recommended, msv),
    latest: policy.latest === null ? null : Math.max(policy.latest, msv),
  };
}
