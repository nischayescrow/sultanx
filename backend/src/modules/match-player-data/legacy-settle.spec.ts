import { GoneException } from '@nestjs/common';
import {
  CLIENT_UPGRADE_REQUIRED,
  legacySettleGone,
  legacySettleRetired,
} from './legacy-settle';
import { MatchPlayerDataService } from './match-player-data.service';

/**
 * QA Wave 1 · Duel 409 finding: a Duel whose ticket failed fell back to the
 * legacy client settle, which paid LXP (+ the level-up RC) but no match RC.
 * With `AUTHORITY_V2_ENFORCED=true` that route is retired (P1 plan T22).
 */
describe('legacy client settle (PATCH /match-player-data/update)', () => {
  const saved = process.env.AUTHORITY_V2_ENFORCED;
  afterEach(() => {
    if (saved === undefined) delete process.env.AUTHORITY_V2_ENFORCED;
    else process.env.AUTHORITY_V2_ENFORCED = saved;
  });

  it('is retired only when AUTHORITY_V2_ENFORCED is "true"', () => {
    expect(legacySettleRetired({ AUTHORITY_V2_ENFORCED: 'true' })).toBe(true);
    expect(legacySettleRetired({ AUTHORITY_V2_ENFORCED: 'false' })).toBe(false);
    expect(legacySettleRetired({})).toBe(false);
  });

  it('410 CLIENT_UPGRADE_REQUIRED', () => {
    const e = legacySettleGone();
    expect(e).toBeInstanceOf(GoneException);
    expect(e.getStatus()).toBe(410);
    expect(e.getResponse()).toMatchObject({ code: CLIENT_UPGRADE_REQUIRED });
  });

  it('flag on: savePlayerMatchData refuses before any read or write (no LXP, no RC, no RXP)', async () => {
    process.env.AUTHORITY_V2_ENFORCED = 'true';
    // Every dependency throws if touched: the refusal comes first.
    const trap = new Proxy(
      {},
      {
        get: (_t, key) => {
          throw new Error(`dependency touched: ${String(key)}`);
        },
      },
    );
    const Ctor = MatchPlayerDataService as unknown as new (
      ...deps: unknown[]
    ) => MatchPlayerDataService;
    const svc = new Ctor(...Array.from({ length: 20 }, () => trap));
    await expect(
      svc.savePlayerMatchData('u1', { match_id: 'm1' } as never),
    ).rejects.toMatchObject({
      status: 410,
      response: { code: CLIENT_UPGRADE_REQUIRED },
    });
  });
});
