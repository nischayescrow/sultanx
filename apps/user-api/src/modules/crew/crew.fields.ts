import { CrewDetail } from './types/crew.type';

/** Keys returned by `CrewService.findById` (`GET /crew/:id`). */
export const CREW_CLIENT_RES_KEYS = [
  'id',
  'name',
  'tag',
  'emblemId',
  'visibility',
  'crewCode',
  'memberCount',
  'maxMembers',
  'officerCount',
  'maxOfficers',
  'seasonRank',
  'score',
  'gapToAbove',
  'above',
  'contributors',
  'standing',
  'crewExp',
  'myRole',
  'members',
  'nameRemoved',
  'emblemsOwned',
  'emblemsTotal',
] as const satisfies readonly (keyof CrewDetail)[];

export type CrewClientResKey = (typeof CREW_CLIENT_RES_KEYS)[number];

/** Build error when a `CrewDetail` key is missing above (`?fields=` → 400). */
type MissingCrewKey = Exclude<keyof CrewDetail, CrewClientResKey>;
export const CREW_FIELDS_COVER_DETAIL: [MissingCrewKey] extends [never]
  ? true
  : MissingCrewKey = true;

const CREW_CLIENT_RES_KEY_SET = new Set<string>(CREW_CLIENT_RES_KEYS);

export class UnknownCrewFieldError extends Error {
  constructor(public readonly invalid: readonly string[]) {
    super(`Unknown crew fields: ${invalid.join(', ')}`);
    this.name = 'UnknownCrewFieldError';
  }
}

/**
 * Parses `fields` query param. Returns null when omitted/blank (full payload).
 * @throws {UnknownCrewFieldError} when any token is not a client crew key.
 */
export function parseCrewFieldQuery(raw?: string): Set<string> | null {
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

  const invalid = requested.filter((key) => !CREW_CLIENT_RES_KEY_SET.has(key));

  if (invalid.length) {
    throw new UnknownCrewFieldError(invalid);
  }

  return new Set(requested);
}

/** Returns only the requested keys from a full crew client payload. */
export function pickCrewFields(
  full: CrewDetail,
  requested: Set<string>,
): CrewDetail {
  const data: Partial<CrewDetail> = {};

  for (const key of requested) {
    if (Object.prototype.hasOwnProperty.call(full, key)) {
      (data as Record<string, unknown>)[key] = full[key as keyof CrewDetail];
    }
  }

  return data as CrewDetail;
}
