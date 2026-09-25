/**
 * UserService.create seed + compensate-on-failure.
 *
 * 1) Happy path: user + default module seeds exist
 * 2) Artificial seed failure: create throws and user is purged
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand --testPathPatterns=user-create-seed
 */
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';
import { UserService } from '../src/modules/user/user.service';
import { PlayerInventoryService } from '../src/modules/player-inventory/player-inventory.service';
import { DevicePlatform } from '../src/modules/user/schemas/user.schema';

describe('UserService.create seed compensate (e2e)', () => {
  let h: E2eHarness;
  let userService: UserService;
  let playerInv: PlayerInventoryService;

  beforeAll(async () => {
    h = await createE2eHarness();
    userService = h.app.get(UserService);
    playerInv = h.app.get(PlayerInventoryService);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  async function countByUserId(collection: string, userId: string) {
    return h.connection.collection(collection).countDocuments({
      userId: new Types.ObjectId(userId),
    });
  }

  it('safe case: create seeds modules and keeps the user', async () => {
    const created = await userService.create({
      firstName: `SeedOk-${h.cleanup.runId.slice(-6)}`,
      primaryPlatform: DevicePlatform.ANDROID,
    });

    const userId = String(created.id ?? created._id);
    h.cleanup.trackUser(userId);

    const user = await h.connection
      .collection('users')
      .findOne({ _id: new Types.ObjectId(userId) });
    expect(user).toBeTruthy();
    expect(user?.playerId).toHaveLength(10);

    expect(await countByUserId('gameSetting', userId)).toBeGreaterThanOrEqual(
      1,
    );
    expect(await countByUserId('leaderboard', userId)).toBeGreaterThanOrEqual(
      1,
    );
    expect(
      await countByUserId('player-inventory', userId),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await countByUserId('daily-reward-progress', userId),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await countByUserId('player-rank-state', userId),
    ).toBeGreaterThanOrEqual(1);
  }, 120000);

  it('seed fail: invents failure then purges the half-created user', async () => {
    const spy = jest
      .spyOn(playerInv, 'create')
      .mockRejectedValueOnce(new Error('ARTIFICIAL_SEED_FAIL_inventory'));

    let thrown: unknown;
    let createdId: string | undefined;

    try {
      // Capture id if create somehow returns (it should not)
      const created = await userService.create({
        firstName: `SeedFail-${h.cleanup.runId.slice(-6)}`,
        primaryPlatform: DevicePlatform.ANDROID,
      });
      createdId = String(created.id ?? created._id);
      h.cleanup.trackUser(createdId);
    } catch (error) {
      thrown = error;
    } finally {
      spy.mockRestore();
    }

    expect(thrown).toBeTruthy();
    expect(String(thrown)).toMatch(/ARTIFICIAL_SEED_FAIL_inventory/);

    // Find any leftover user with that name prefix (should be none after purge)
    const leftovers = await h.connection
      .collection('users')
      .find({
        firstName: new RegExp(`^SeedFail-${h.cleanup.runId.slice(-6)}`),
      })
      .toArray();

    expect(leftovers).toHaveLength(0);

    if (createdId) {
      expect(
        await h.connection
          .collection('users')
          .findOne({ _id: new Types.ObjectId(createdId) }),
      ).toBeNull();
    }
  }, 120000);
});
