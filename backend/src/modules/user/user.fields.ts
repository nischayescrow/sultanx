import { UserDocType } from './types/user.type';

/** Keys returned by `UserService.findById` client view (`GET /user/find`). */
export const USER_CLIENT_RES_KEYS = [
  'id',
  'first_name',
  'last_name',
  'picture',
  'totalCoins',
  'totalTickets',
  'totalRc',
  'totalRg',
  'totalXp',
  'totalDriftScore',
  'rank_text',
  'rank_id',
  'level',
  'level_target',
  'currentBase_XP',
  'xpFillImage_Percentage',
  'tutorial_progress',
  'live_status',
  'completedMatches',
  'accountLinked',
  'showLinkPrompt',
  'selected_mode',
] as const;

export type UserClientResKey = (typeof USER_CLIENT_RES_KEYS)[number];

const USER_CLIENT_RES_KEY_SET = new Set<string>(USER_CLIENT_RES_KEYS);

export class UnknownUserFieldError extends Error {
  constructor(public readonly invalid: readonly string[]) {
    super(`Unknown user fields: ${invalid.join(', ')}`);
    this.name = 'UnknownUserFieldError';
  }
}

/**
 * Parses `fields` query param. Returns null when omitted/blank (full payload).
 * @throws {UnknownUserFieldError} when any token is not a client user key.
 */
export function parseUserFieldQuery(raw?: string): Set<string> | null {
  if (raw === undefined || raw === null || raw.trim() === '') {
    return null;
  }

  const requested = [
    ...new Set(
      raw
        .split(',')
        .map((token) => token.trim())
        .filter(Boolean),
    ),
  ];

  const invalid = requested.filter((key) => !USER_CLIENT_RES_KEY_SET.has(key));

  if (invalid.length) {
    throw new UnknownUserFieldError(invalid);
  }

  return new Set(requested);
}

/** Returns only the requested keys from a full user client payload. */
export function pickUserFields(
  full: UserDocType,
  requested: Set<string>,
): UserDocType {
  const data: Partial<UserDocType> = {};

  for (const key of requested) {
    if (Object.prototype.hasOwnProperty.call(full, key)) {
      (data as Record<string, unknown>)[key] = full[key as keyof UserDocType];
    }
  }

  return data as UserDocType;
}
