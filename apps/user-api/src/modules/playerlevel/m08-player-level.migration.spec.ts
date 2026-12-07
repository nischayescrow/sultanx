import { LEVEL_REWARDS_DEFAULTS } from '@/modules/config/keys/level-rewards.schema';
import { CONFIG_REGISTRY } from '@/modules/config/keys/registry';
import { UserRepository } from '@/modules/user/repositories/user.repository';

type LevelState = {
  level?: number;
  totalXp?: number;
  levelTarget?: number;
  isMaxLevel?: boolean;
};
type Migration = {
  LEVEL_REWARDS_V1: unknown;
  nextLevelState(user: LevelState): {
    capped: boolean;
    next: Required<LevelState>;
  } | null;
  up(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261024070203-m08PlayerLevelCap.js') as Migration;

describe('migration m08PlayerLevelCap (A5: cap silently)', () => {
  it('seeds the 2026-10-23 level_rewards payload; read-upgraded it equals the current default (MF13)', () => {
    // v1 still names stamps / emotes / the companion (cut 2026-11-16); the
    // registry upgrade (and the MF13 migration) map them to the GDD rows.
    expect(CONFIG_REGISTRY.level_rewards.upgradeStored!(migration.LEVEL_REWARDS_V1)).toEqual(
      LEVEL_REWARDS_DEFAULTS,
    );
  });

  it('caps accounts above L50: level 50, totalXp 122,500, isMaxLevel (no clawback of anything else)', () => {
    expect(migration.nextLevelState({ level: 62, totalXp: 300_000, levelTarget: 1 })).toEqual({
      capped: true,
      next: { level: 50, totalXp: 122_500, levelTarget: 122_500, isMaxLevel: true },
    });
    expect(migration.nextLevelState({ level: 50, totalXp: 130_000, levelTarget: 0 })?.capped).toBe(true);
  });

  it('re-aligns to the 100 × N curve without lowering a level; leaves aligned users alone', () => {
    expect(migration.nextLevelState({ level: 1, totalXp: 1875, levelTarget: 300 })?.next).toEqual({
      level: 6,
      totalXp: 1875,
      levelTarget: 2100,
      isMaxLevel: false,
    });
    expect(migration.nextLevelState({ level: 5, totalXp: 0, levelTarget: 999 })?.next).toMatchObject({ level: 5, levelTarget: 1500 });
    expect(migration.nextLevelState({ level: 1, totalXp: 0, levelTarget: 100 })).toBeNull();
  });

  it('up: one audit row per capped account, a summary row for target-only changes, config seeded once', async () => {
    const users = [
      { _id: 'u1', level: 60, totalXp: 200_000, levelTarget: 5 },
      { _id: 'u2', level: 1, totalXp: 0, levelTarget: 300 },
      { _id: 'u3', level: 1, totalXp: 0, levelTarget: 100 },
    ];
    const audit: Record<string, unknown>[] = [];
    const config: Record<string, unknown>[] = [];
    const db = {
      collection: (name: string) => ({
        countDocuments: async () => config.length,
        insertOne: async (doc: Record<string, unknown>) => config.push(doc),
        insertMany: async (docs: Record<string, unknown>[]) => audit.push(...docs),
        find: () => ({
          async *[Symbol.asyncIterator]() {
            yield* users;
          },
        }),
        bulkWrite: async (ops: { updateOne: { filter: { _id: string }; update: { $set: object } } }[]) => {
          if (name !== 'users') throw new Error(name);
          for (const op of ops) {
            Object.assign(users.find((u) => u._id === op.updateOne.filter._id)!, op.updateOne.update.$set);
          }
        },
      }),
    };
    await migration.up(db);
    await migration.up(db);

    expect(config).toHaveLength(1);
    expect(users[0]).toMatchObject({ level: 50, totalXp: 122_500, isMaxLevel: true });
    expect(users[1]).toMatchObject({ level: 1, levelTarget: 100 });
    expect(audit.map((a) => a.target)).toEqual(['user:u1', 'users:levelTarget']);
    expect(audit[0]).toMatchObject({
      role: 'SYSTEM',
      before: { level: 60, totalXp: 200_000 },
      reason: expect.stringMatching(/capped at Level 50/),
    });
  });

  it('user repo clamp: adds LXP up to the cap, never lowers a total above it', () => {
    expect(UserRepository.cappedXp(117_599, 4901)).toBe(122_500);
    expect(UserRepository.cappedXp(122_500, 500)).toBe(122_500);
    expect(UserRepository.cappedXp(130_000, 10)).toBe(130_000);
    expect(UserRepository.cappedXp(100, 50)).toBe(150);
  });
});
