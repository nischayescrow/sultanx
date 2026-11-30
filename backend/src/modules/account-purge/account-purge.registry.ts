import { Injectable } from '@nestjs/common';

/**
 * Account deletion steps owned by other modules (M12 "purge through module
 * hooks"). Each module registers its own step at startup, so `UserService`
 * runs them without importing those modules' services: importing them made
 * `redis.service → socket.service → user.service → match-settle → …` load in
 * a loop and left `RedisService` undefined in Telemetry / Match /
 * Matchmaking. The ids are also the persisted resume step ids
 * (`delete-acc-req.completedSteps`), so never rename one.
 */
export const ACCOUNT_PURGE_HOOK_IDS = [
  'lobby-popups',
  'training-bests',
  'matchmaking',
  'achievement-trxn',
  'mission-trxn',
  'data-exports',
  'match-history',
  'crew',
  'battle-pass',
  'live-events',
  'reward-grant',
  'store',
  'plates',
  'rename-cards',
  // M25: GA4 instance IDs + install attribution.
  'analytics',
  // BF24: profile / garage views by and of this Captain.
  'profile-views',
] as const;

export type AccountPurgeHookId = (typeof ACCOUNT_PURGE_HOOK_IDS)[number];

export type AccountPurgeContext = {
  userId: string;
  /** The Captain's Player ID, looked up once per purge run. */
  playerId: () => Promise<string | null>;
};

export type AccountPurgeHook = (ctx: AccountPurgeContext) => Promise<unknown>;

@Injectable()
export class AccountPurgeRegistry {
  private readonly hooks = new Map<AccountPurgeHookId, AccountPurgeHook>();

  register(id: AccountPurgeHookId, hook: AccountPurgeHook): void {
    if (this.hooks.has(id)) {
      throw new Error(`Account purge step "${id}" is registered twice`);
    }
    this.hooks.set(id, hook);
  }

  /** Runs one step; a step whose module never registered fails (retried later). */
  async run(
    id: AccountPurgeHookId,
    ctx: AccountPurgeContext,
  ): Promise<unknown> {
    const hook = this.hooks.get(id);
    if (!hook) {
      throw new Error(`Account purge step "${id}" is not registered`);
    }
    return await hook(ctx);
  }
}
