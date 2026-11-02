/** SET-05 steering scheme as the client sees it (maps to `gameControlType`). */
export const STEERING_SCHEMES = ['tap_buttons', 'steering_wheel'] as const;
export type SteeringScheme = (typeof STEERING_SCHEMES)[number];

export const DRIFT_BUTTON_SIDES = ['left', 'right'] as const;
export type DriftButton = (typeof DRIFT_BUTTON_SIDES)[number];

/**
 * Where the effective viewer-list flag comes from: the Captain's own choice,
 * the `account_privacy.viewer_list_default` config, or nothing yet (OI-020).
 */
export type ViewerListSource = 'captain' | 'config_default' | 'undecided';

/** `GET /settings` and `PATCH /settings` payload (SET-04, SET-05, SET-12). */
export type SettingsView = {
  audio: { master: number; music: number; sfx: number; voice: number };
  controls: {
    steering: SteeringScheme;
    /** null = the Captain has not picked (the GDD gives no default). */
    drift_button: DriftButton | null;
    /** 1-10; null = not picked (the GDD gives no default). */
    sensitivity: number | null;
  };
  privacy: {
    /** null only while `source` is 'undecided'. */
    appear_in_viewer_lists: boolean | null;
    source: ViewerListSource;
  };
};

/** Settings Defaults sheet values for docs written before M12. */
export const AUDIO_DEFAULTS = {
  master: 100,
  music: 75,
  sfx: 90,
  voice: 85,
} as const;

/** Profile Rule 17: the Captain's choice wins, else the config default. */
export function effectiveViewerListFlag(
  stored: boolean | null | undefined,
  configDefault: boolean | null,
): { value: boolean | null; source: ViewerListSource } {
  if (typeof stored === 'boolean') return { value: stored, source: 'captain' };
  if (configDefault !== null) {
    return { value: configDefault, source: 'config_default' };
  }
  return { value: null, source: 'undecided' };
}

export const DataExportCode = {
  /** One open request at a time (SET-14 shows "Requested"). */
  EXPORT_PENDING: 'EXPORT_PENDING',
  EXPORT_NOT_FOUND: 'EXPORT_NOT_FOUND',
  EXPORT_NOT_READY: 'EXPORT_NOT_READY',
} as const;

export type DataExportStatus = 'pending' | 'building' | 'ready' | 'failed';

export type DataExportView = {
  id: string;
  status: DataExportStatus;
  requested_at: string;
  ready_at: string | null;
  /** The file is deleted at this time (matches the 90-day Inbox row). */
  expires_at: string | null;
  bytes: number | null;
};
