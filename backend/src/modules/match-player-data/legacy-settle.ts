import { GoneException } from '@nestjs/common';

/** 410 code on the retired client-reported settle (P1 plan T22 / T30). */
export const CLIENT_UPGRADE_REQUIRED = 'CLIENT_UPGRADE_REQUIRED';

/**
 * `AUTHORITY_V2_ENFORCED=true` retires the client-reported settle
 * (`PATCH /match-player-data/update`): every match pays through the server
 * settle (ticket → telemetry → finish → result), so LXP, RC, RXP, BPXP,
 * missions and achievements move together, from server numbers only. While
 * it is off, old builds keep the legacy path, which pays LXP but never RC
 * (the ledger refuses RC outside it): QA Wave 1, Duel 409 finding.
 * Flip it with a minimum-build bump (P1 plan Q-5).
 */
export function legacySettleRetired(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.AUTHORITY_V2_ENFORCED === 'true';
}

export function legacySettleGone(): GoneException {
  return new GoneException({
    code: CLIENT_UPGRADE_REQUIRED,
    message:
      'Client-reported settle is retired; matches settle on the server (POST /matches/tickets)',
  });
}
