import { RecentPlayerService } from './recent-player.service';
import type { RecentPlayerRepository } from './repositories/recent-player.repository';
import type { RedisService } from '../redis/redis.service';
import type { BotLookupService } from '../bot/bot-lookup.service';
import type { UserService } from '../user/user.service';
import type { GameSettingService } from '../game-setting/game-setting.service';
import type { LocalizationService } from '../localization/localization.service';

/**
 * BF37 (Kanak's Crew / Friends test 2026-12-03): a bot is never a Recent
 * Player. Game Modes #39: bot rows get Mute only (no Add friend, no
 * Mini-Card); Recent Players' only action is Add Friend (Friend System #19).
 */
describe('RecentPlayerService.recordEncounter (BF37 no bots)', () => {
  const CAPTAIN = '64b000000000000000000001';
  const OTHER = '64b000000000000000000002';
  const BOT = '64b0000000000000000000b1';

  let repo: { touch: jest.Mock; trimOwner: jest.Mock };
  let redis: { del: jest.Mock };
  let bots: { botUserIds: jest.Mock };
  let svc: RecentPlayerService;

  beforeEach(() => {
    repo = {
      touch: jest.fn().mockResolvedValue(undefined),
      trimOwner: jest.fn().mockResolvedValue(undefined),
    };
    redis = { del: jest.fn().mockResolvedValue(1) };
    bots = {
      botUserIds: jest.fn(
        async (ids: string[]) => new Set(ids.filter((id) => id === BOT)),
      ),
    };
    svc = new RecentPlayerService(
      repo as unknown as RecentPlayerRepository,
      {} as UserService,
      redis as unknown as RedisService,
      {} as GameSettingService,
      {} as LocalizationService,
      bots as unknown as BotLookupService,
    );
  });

  it('two Captains: both lists get the other, newest 50 kept, caches dropped', async () => {
    await svc.recordEncounter(CAPTAIN, OTHER, 'gm1', { match_id: 'm1' });

    expect(bots.botUserIds).toHaveBeenCalledWith([CAPTAIN, OTHER]);
    expect(repo.touch).toHaveBeenCalledTimes(2);
    expect(repo.touch).toHaveBeenCalledWith(
      CAPTAIN,
      OTHER,
      'gm1',
      expect.any(Date),
      { match_id: 'm1' },
    );
    expect(repo.touch).toHaveBeenCalledWith(
      OTHER,
      CAPTAIN,
      'gm1',
      expect.any(Date),
      { match_id: 'm1' },
    );
    expect(repo.trimOwner).toHaveBeenCalledWith(CAPTAIN, 50);
    expect(repo.trimOwner).toHaveBeenCalledWith(OTHER, 50);
    expect(redis.del).toHaveBeenCalledWith(`recentPlayersData:user:${CAPTAIN}`);
  });

  it('a bot opponent is never written to either list', async () => {
    await svc.recordEncounter(CAPTAIN, BOT, 'gm1', { match_id: 'm1' });

    expect(repo.touch).not.toHaveBeenCalled();
    expect(repo.trimOwner).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('a bot on the owner side is refused too (custom room / legacy writers)', async () => {
    await svc.recordEncounter(BOT, CAPTAIN, null);

    expect(repo.touch).not.toHaveBeenCalled();
  });

  it('self or a missing id writes nothing and asks nothing', async () => {
    await svc.recordEncounter(CAPTAIN, CAPTAIN, null);
    await svc.recordEncounter(CAPTAIN, '', null);

    expect(bots.botUserIds).not.toHaveBeenCalled();
    expect(repo.touch).not.toHaveBeenCalled();
  });

  it('the bot lookup failing fails the step (settle retries it), no half write', async () => {
    bots.botUserIds.mockRejectedValueOnce(new Error('mongo down'));

    await expect(svc.recordEncounter(CAPTAIN, OTHER, null)).rejects.toThrow(
      'mongo down',
    );
    expect(repo.touch).not.toHaveBeenCalled();
  });
});
