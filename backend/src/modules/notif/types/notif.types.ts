/**
 * The 6 notification categories (Notifications R10, Settings R3). Each has a
 * player toggle and an Android channel with the same id (Architecture).
 * System off stops System pushes only; System messages always reach the Inbox.
 */
export enum NotifCategory {
  ECONOMY = 'economy',
  PROGRESSION = 'progression',
  LIVEOPS = 'liveops',
  SOCIAL = 'social',
  MONETIZATION = 'monetization',
  SYSTEM = 'system',
}

export const NOTIF_CATEGORIES: readonly NotifCategory[] = [
  NotifCategory.ECONOMY,
  NotifCategory.PROGRESSION,
  NotifCategory.LIVEOPS,
  NotifCategory.SOCIAL,
  NotifCategory.MONETIZATION,
  NotifCategory.SYSTEM,
];

export type CategoryFlags = Record<NotifCategory, boolean>;

export const allCategoriesOn = (): CategoryFlags => ({
  economy: true,
  progression: true,
  liveops: true,
  social: true,
  monetization: true,
  system: true,
});

export enum NotifPlatform {
  ANDROID = 'android',
  IOS = 'ios',
}

/** OS permission as the client last saw it (Data Model `permission_state`). */
export enum NotifPermission {
  GRANTED = 'granted',
  DENIED = 'denied',
  PROVISIONAL = 'provisional',
  UNDETERMINED = 'undetermined',
}

export enum FatigueState {
  NORMAL = 'normal',
  THROTTLED = 'throttled',
}

/** Data Model `send_log.suppress_reason` (suppressions are logged too). */
export enum SuppressReason {
  KILL_SWITCH = 'killswitch',
  HOLDOUT = 'holdout',
  CAP = 'cap',
  COLLISION = 'collision',
  QUIET = 'quiet',
  RAMADAN = 'ramadan',
  DEDUPE = 'dedupe',
  OPT_OUT = 'optout',
  FATIGUE = 'fatigue',
  NO_TOKEN = 'no_token',
  /** The send window or expiry passed before a deferred send could go. */
  EXPIRED = 'expired',
}

export enum SendOutcome {
  /** Claimed; the FCM call is in flight. */
  PENDING = 'pending',
  SENT = 'sent',
  FAILED = 'failed',
  SUPPRESSED = 'suppressed',
  /** Moved to the end of quiet hours / into the Ramadan window. */
  DEFERRED = 'deferred',
}

/** Client delivery events (Tracking EV-032…035). */
export enum DeliveryEvent {
  RECEIVED = 'received',
  OPENED = 'opened',
  DISMISSED = 'dismissed',
  DEEPLINK_LANDED = 'deeplink_landed',
}

/** Socket event for an online Captain: the client shows a foreground card. */
export const NOTIF_PUSH_EVENT = 'notif:push';

/** FCM payload `data` (strings only; ids + display strings, Compliance). */
export interface PushPayloadData {
  send_id: string;
  nt: string;
  category: NotifCategory;
  deeplink: string;
  campaign_id?: string;
  variant?: string;
}
