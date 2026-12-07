import type { ClientPopupView } from '@/modules/config/types/client-config-view.types';

/** Why a live popup is not served to a Captain now. */
/** `audience` (BF34b #5): the Captain is not in the popup's segment. */
export type PopupBlock =
  'not_live' | 'audience' | 'matches' | 'cooldown' | 'per_day' | 'per_window';

/** `GET /lobby/popups` → `data`. */
export interface LobbyPopupsView {
  /** Popups per session across all popups (client rule, default 1). */
  max_per_session: number;
  /** Popups this Captain may see now, priority first (1 = highest). */
  items: ClientPopupView[];
}

/** `POST /lobby/popups/:id/shown` → `data`. */
export interface PopupShownView {
  id: string;
  shown_at: string;
  /**
   * Rows 14 + 16: no popup (Battle Pass aside) shows again before this instant (global
   * cooldown); equals `shown_at` for popups without a cooldown.
   */
  cooldown_ends_at: string;
  /** True when this impression id was already counted. */
  replay: boolean;
}
