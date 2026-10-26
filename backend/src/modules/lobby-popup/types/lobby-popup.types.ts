import type { ClientPopupView } from '@/modules/config/types/client-config-view.types';

/** Why a live popup is not served to a Captain now. */
export type PopupBlock =
  'not_live' | 'matches' | 'cooldown' | 'per_day' | 'per_window';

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
  /** The same popup does not show again before this instant. */
  cooldown_ends_at: string;
  /** True when this impression id was already counted. */
  replay: boolean;
}
