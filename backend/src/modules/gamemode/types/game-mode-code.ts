/**
 * One mode-id space shared by the server, the match ticket contract and Unity
 * (Handoff D8). `identity` stays for legacy callers; new code uses `code`.
 */
export enum GameModeCode {
  DRIFT_DUEL = 'drift_duel',
  ELIMINATION = 'elimination',
  DRIFT_CLUB = 'drift_club',
  TRAINING = 'training',
  /** Post-launch modes, reserved so ids never change later. */
  ROYAL_CHASE = 'royal_chase',
  DHC_MINI = 'dhc_mini',
  DHC_LONG = 'dhc_long',
}

/**
 * Launch mode names as the GDD writes them (Game Modes). BF70 · TC-183: a player-
 * facing name comes from the code; the stored row's name is admin text and the
 * old Duel row still reads "DRIFT DUAL".
 */
export const GAME_MODE_NAMES: Readonly<Partial<Record<GameModeCode, string>>> =
  {
    [GameModeCode.DRIFT_DUEL]: 'Drift Duel',
    [GameModeCode.ELIMINATION]: 'Elimination',
    [GameModeCode.DRIFT_CLUB]: 'Drift Club',
    [GameModeCode.TRAINING]: 'Training',
  };

/** Legacy `GameMode.identity` values → canonical code. */
export const LEGACY_IDENTITY_TO_CODE: Readonly<Record<string, GameModeCode>> = {
  DriftDual: GameModeCode.DRIFT_DUEL,
  Eliminate: GameModeCode.ELIMINATION,
  FreeToPlay: GameModeCode.DRIFT_CLUB,
  Training: GameModeCode.TRAINING,
};

const CODES = new Set<string>(Object.values(GameModeCode));

export function isGameModeCode(value: unknown): value is GameModeCode {
  return typeof value === 'string' && CODES.has(value);
}

/** Canonical code for a legacy identity, or undefined when unknown. */
export function gameModeCodeForIdentity(
  identity: string | null | undefined,
): GameModeCode | undefined {
  if (!identity) return undefined;
  return LEGACY_IDENTITY_TO_CODE[identity];
}

/** Legacy identities that map to `code` (empty for codes with no legacy row). */
export function legacyIdentitiesForCode(code: GameModeCode): string[] {
  return Object.entries(LEGACY_IDENTITY_TO_CODE)
    .filter(([, mapped]) => mapped === code)
    .map(([identity]) => identity);
}
