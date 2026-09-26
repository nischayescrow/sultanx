export const PRESENCE_DEADLINES_KEY = 'presence:deadlines';

export enum PresenceState {
  ONLINE = 'online',
  GRACE = 'grace',
}

export enum PresenceDeadlineKind {
  LEASE = 'lease',
  GRACE = 'grace',
}

export type RegisterPresenceResult = {
  previousSocketId: string | null;
  previousState: PresenceState | null;
  /** True only when the user was fully offline before this registration. */
  shouldAnnounceOnline: boolean;
};

export type PresenceDeadline = {
  userId: string;
  socketId: string;
  kind: PresenceDeadlineKind;
};

/** Redis hash key holding the authoritative socket + state for a user. */
export function presenceOwnerKey(userId: string): string {
  return `presence:owner:${userId}`;
}

/** Per-socket lease key refreshed while the connection is alive. */
export function presenceLeaseKey(userId: string, socketId: string): string {
  return `presence:lease:${userId}:${socketId}`;
}

/** ZSET member encoding user, socket, and lease vs grace deadline kind. */
export function presenceDeadlineMember(
  userId: string,
  socketId: string,
  kind: PresenceDeadlineKind,
): string {
  return `${userId}|${socketId}|${kind}`;
}

/** Parses ZSET member strings produced by {@link presenceDeadlineMember}. */
export function parsePresenceDeadlineMember(
  member: string,
): PresenceDeadline | null {
  const [userId, socketId, kind] = member.split('|');
  if (
    !userId ||
    !socketId ||
    (kind !== PresenceDeadlineKind.LEASE && kind !== PresenceDeadlineKind.GRACE)
  ) {
    return null;
  }

  return { userId, socketId, kind };
}

export function getPresenceLeaseTtlMs(): number {
  return Number(process.env.PRESENCE_LEASE_TTL_MS ?? 60_000);
}

export function getPresenceRefreshMs(): number {
  return Number(process.env.PRESENCE_REFRESH_MS ?? 20_000);
}

export function getPresenceGraceMs(): number {
  return Number(process.env.PRESENCE_GRACE_MS ?? 10_000);
}

export function getPresenceReaperIntervalMs(): number {
  return Number(process.env.PRESENCE_REAPER_INTERVAL_MS ?? 2_000);
}

/** Comma-separated SOCKET_ALLOWED_ORIGINS for optional browser clients.
 * Empty = Unity-only (missing Origin allowed; any browser Origin rejected).
 */
export function getSocketAllowedOrigins(): string[] {
  return (process.env.SOCKET_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Unity-first CORS: allow requests with no Origin (native/Unity).
 * Browser Origins require an explicit SOCKET_ALLOWED_ORIGINS entry.
 */
export function isAllowedCorsOrigin(origin?: string | null): boolean {
  if (!origin) return true;
  return getSocketAllowedOrigins().includes(origin);
}
