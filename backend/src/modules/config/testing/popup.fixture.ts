import type { PopupItem } from '../keys/popups.schema';

/** A valid, enabled event popup; override any field per test. */
export function popupItem(overrides: Partial<PopupItem> = {}): PopupItem {
  return {
    id: 'POP-001',
    enabled: true,
    target: { kind: 'event', ref: 'EVT-001' },
    title: { en: 'Desert Cup', ar: null },
    body: { en: 'The weekend event is live.', ar: null },
    cta: { en: 'Open event', ar: null },
    art: null,
    window: {
      from: '2026-01-01T00:00:00.000Z',
      to: '2099-01-01T00:00:00.000Z',
    },
    priority: 1,
    audience: 'all',
    platforms: ['android', 'ios'],
    min_build: null,
    per_session: 1,
    cooldown_h: 24,
    per_day: null,
    per_window: null,
    ...overrides,
  };
}
