import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { SeasonRankResetService } from './season-rank-reset.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { SeasonRankResetRun } from './schemas/season-rank-reset-run.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RemoteConfigService } from '../config/config.service';
import { ClockService } from '../clock/clock.service';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RankSeasonService } from '../season/rank-season.service';
import { TestAccountLookup } from '../test-account/test-account.lookup';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';

/** Season 1 ends 1 Feb 2027 00:00 Asia/Riyadh (= 31 Jan 21:00 UTC). */
const S1_END = new Date('2027-01-31T21:00:00.000Z');
const S2_END = new Date('2027-03-31T21:00:00.000Z');
const AFTER_S1 = new Date('2027-02-01T00:00:00.000Z');

describe('SeasonRankResetService (BF21)', () => {
  let service: SeasonRankResetService;

  const lean = (value: unknown) => ({ lean: () => Promise.resolve(value) });
  const runs = {
    findOne: jest.fn(),
    updateOne: jest.fn().mockResolvedValue({}),
  };
  const rankStates = {
    ensureForUser: jest.fn(),
    ensureForCurrentSeason: jest.fn(),
    syncUserDisplayRank: jest.fn().mockResolvedValue(undefined),
    updateState: jest.fn().mockResolvedValue({}),
  };
  const stateRepo = {
    listSeasonUserIds: jest.fn(),
    findByUserAndSeason: jest.fn(),
  };
  const seasonView = (seasonId: number) => ({
    seasonId,
    name: { en: `Season ${seasonId}`, ar: null },
  });
  const rankSeasons = {
    seasonIdAt: jest.fn(),
    bounds: jest.fn(),
    bySeasonId: jest.fn((id: number) => Promise.resolve(seasonView(id))),
  };
  const config = { get: jest.fn() };
  const clock = { now: jest.fn() };
  const redis = {
    tryLock: jest.fn().mockResolvedValue(true),
    unlock: jest.fn().mockResolvedValue(undefined),
  };
  const testAccounts = { isTest: jest.fn().mockResolvedValue(false) };

  beforeEach(async () => {
    jest.clearAllMocks();
    clock.now.mockReturnValue(AFTER_S1);
    rankSeasons.seasonIdAt.mockResolvedValue(2);
    rankSeasons.bounds.mockImplementation((id: number) =>
      Promise.resolve({ start: new Date(0), end: id === 1 ? S1_END : S2_END }),
    );
    redis.tryLock.mockResolvedValue(true);
    testAccounts.isTest.mockResolvedValue(false);
    config.get.mockResolvedValue({
      seasons: [
        {
          season_id: 1,
          trails: {
            saqr: 'TRL-101',
            fursan: 'TRL-102',
            ameer: 'TRL-103',
            malik: 'TRL-104',
            sultan_x: 'TRL-105',
          },
        },
      ],
    });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SeasonRankResetService,
        { provide: getModelToken(SeasonRankResetRun.name), useValue: runs },
        { provide: PlayerRankStateService, useValue: rankStates },
        { provide: PlayerRankStateRepository, useValue: stateRepo },
        { provide: RankSeasonService, useValue: rankSeasons },
        {
          provide: RankConfigService,
          useValue: {
            getActive: jest
              .fn()
              .mockResolvedValue(buildDefaultRankConfigPayload()),
          },
        },
        { provide: RemoteConfigService, useValue: config },
        { provide: ClockService, useValue: clock },
        { provide: RedisService, useValue: redis },
        {
          provide: GameSettingService,
          useValue: {
            getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
          },
        },
        {
          provide: LocalizationService,
          useValue: { translate: jest.fn((f: { en: string }) => f.en) },
        },
        { provide: TestAccountLookup, useValue: testAccounts },
      ],
    }).compile();
    service = module.get(SeasonRankResetService);
  });

  describe('softReset', () => {
    it('#16: not before 00:00 Riyadh on the 1st (23:59:59 is still Season 1)', async () => {
      const at = new Date(S1_END.getTime() - 1000);
      await expect(service.softReset(1, at)).resolves.toEqual({
        fromSeasonId: 1,
        status: 'not_ended',
        endsAt: S1_END,
      });
      expect(redis.tryLock).not.toHaveBeenCalled();
    });

    it('creates the next season row for every Captain of the ended season', async () => {
      runs.findOne.mockReturnValue(lean(null));
      stateRepo.listSeasonUserIds
        .mockResolvedValueOnce([
          { _id: 'a1', userId: 'u1' },
          { _id: 'a2', userId: 'u2' },
        ])
        .mockResolvedValueOnce([]);
      stateRepo.findByUserAndSeason
        .mockResolvedValueOnce(null) // u1: new
        .mockResolvedValueOnce({ _id: 'x' }); // u2: already read at login
      rankStates.ensureForUser
        .mockResolvedValueOnce({ rank: PlayerRankNo.FURSAN })
        .mockResolvedValueOnce({ rank: PlayerRankNo.SAQR });

      const result = await service.softReset(1, S1_END);

      expect(result).toEqual({
        fromSeasonId: 1,
        toSeasonId: 2,
        status: 'done',
        scanned: 2,
        created: 1,
        alreadyDone: false,
      });
      expect(rankStates.ensureForUser).toHaveBeenCalledWith('u1', 2);
      expect(rankStates.ensureForUser).toHaveBeenCalledWith('u2', 2);
      // Season 2 is current: User.rank moves at the reset.
      expect(rankStates.syncUserDisplayRank).toHaveBeenCalledWith(
        'u1',
        PlayerRankNo.FURSAN,
      );
      expect(stateRepo.listSeasonUserIds).toHaveBeenLastCalledWith({
        seasonId: 1,
        afterId: 'a2',
        limit: 500,
      });
      expect(runs.updateOne).toHaveBeenLastCalledWith(
        { fromSeasonId: 1 },
        { $set: expect.objectContaining({ status: 'done', scanned: 2 }) },
      );
      expect(redis.unlock).toHaveBeenCalled();
    });

    it('is idempotent: a finished run is not run again', async () => {
      runs.findOne.mockReturnValue(
        lean({ status: 'done', scanned: 7, created: 3 }),
      );
      await expect(service.softReset(1, S1_END)).resolves.toEqual(
        expect.objectContaining({ status: 'done', alreadyDone: true }),
      );
      expect(stateRepo.listSeasonUserIds).not.toHaveBeenCalled();
    });

    it('answers busy while another instance holds the lock', async () => {
      runs.findOne.mockReturnValue(lean(null));
      redis.tryLock.mockResolvedValueOnce(false);
      await expect(service.softReset(1, S1_END)).resolves.toEqual({
        fromSeasonId: 1,
        status: 'busy',
      });
    });

    it('a failing Captain does not stop the run', async () => {
      runs.findOne.mockReturnValue(lean(null));
      stateRepo.listSeasonUserIds
        .mockResolvedValueOnce([{ _id: 'a1', userId: 'u1' }])
        .mockResolvedValueOnce([]);
      stateRepo.findByUserAndSeason.mockResolvedValue(null);
      rankStates.ensureForUser.mockRejectedValueOnce(new Error('boom'));
      await expect(service.softReset(1, S1_END)).resolves.toEqual(
        expect.objectContaining({ status: 'done', scanned: 1, created: 0 }),
      );
    });
  });

  describe('runEndedSeasons', () => {
    it('resets ended seasons oldest first and skips finished ones', async () => {
      rankSeasons.seasonIdAt.mockResolvedValue(3);
      clock.now.mockReturnValue(new Date('2027-04-01T00:00:00.000Z'));
      runs.findOne
        .mockReturnValueOnce(lean({ status: 'done' })) // season 1 done
        .mockReturnValue(lean(null));
      stateRepo.listSeasonUserIds.mockResolvedValue([]);

      const out = await service.runEndedSeasons();
      expect(out).toEqual([
        expect.objectContaining({ fromSeasonId: 2, status: 'done' }),
      ]);
    });

    it('nothing to do in Season 1', async () => {
      rankSeasons.seasonIdAt.mockResolvedValue(1);
      await expect(service.runEndedSeasons()).resolves.toEqual([]);
      expect(runs.findOne).not.toHaveBeenCalled();
    });
  });

  describe('PRG-04 reveal', () => {
    const current = (endRank: PlayerRankNo, shownAt: Date | null = null) => ({
      seasonId: 2,
      rank: PlayerRankNo.FURSAN,
      subTier: RankSubTier.III,
      rankXp: 565,
      seasonEndReveal: { fromSeasonId: 1, endRank, shownAt },
    });

    it('PRG-04b: ended rank → start rank, RXP bar and the tinted trail', async () => {
      rankStates.ensureForCurrentSeason.mockResolvedValue(
        current(PlayerRankNo.MALIK),
      );
      const view = await service.getReveal('u1');
      expect(view).toEqual({
        ended: { seasonId: 1, name: 'Season 1', rank: PlayerRankNo.MALIK },
        start: {
          seasonId: 2,
          name: 'Season 2',
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.III,
          rankXp: 565,
          xpPerSubTier: expect.any(Number),
        },
        trail: { tint: 'malik', itemId: 'TRL-104' },
      });
    });

    it('PRG-04c: Salik gets no trail', async () => {
      rankStates.ensureForCurrentSeason.mockResolvedValue({
        ...current(PlayerRankNo.SALIK),
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 0,
      });
      expect((await service.getReveal('u1'))?.trail).toBeNull();
    });

    it('PRG-04d: Sultan X shows the base design; null item until Live Ops sets it', async () => {
      config.get.mockResolvedValue({ seasons: [] });
      rankStates.ensureForCurrentSeason.mockResolvedValue(
        current(PlayerRankNo.SULTAN_X),
      );
      expect((await service.getReveal('u1'))?.trail).toEqual({
        tint: 'sultan_x',
        itemId: null,
      });
    });

    it('QA test accounts get no season-end trail (#6)', async () => {
      testAccounts.isTest.mockResolvedValue(true);
      rankStates.ensureForCurrentSeason.mockResolvedValue(
        current(PlayerRankNo.AMEER),
      );
      expect((await service.getReveal('u1'))?.trail).toBeNull();
    });

    it("shows once: null after the ack and in a Captain's first season", async () => {
      rankStates.ensureForCurrentSeason.mockResolvedValueOnce(
        current(PlayerRankNo.MALIK, new Date()),
      );
      await expect(service.getReveal('u1')).resolves.toBeNull();
      rankStates.ensureForCurrentSeason.mockResolvedValueOnce({
        seasonId: 1,
        seasonEndReveal: null,
      });
      await expect(service.getReveal('u1')).resolves.toBeNull();
    });

    it('ack stamps shownAt once (idempotent)', async () => {
      const state = current(PlayerRankNo.MALIK);
      rankStates.ensureForCurrentSeason.mockResolvedValueOnce(state);
      await expect(service.ackReveal('u1')).resolves.toEqual({ shown: true });
      expect(rankStates.updateState).toHaveBeenCalledWith(
        'u1',
        {
          seasonEndReveal: {
            fromSeasonId: 1,
            endRank: PlayerRankNo.MALIK,
            shownAt: AFTER_S1,
          },
        },
        2,
        state,
      );

      rankStates.ensureForCurrentSeason.mockResolvedValueOnce(
        current(PlayerRankNo.MALIK, AFTER_S1),
      );
      await expect(service.ackReveal('u1')).resolves.toEqual({ shown: true });
      expect(rankStates.updateState).toHaveBeenCalledTimes(1);
    });
  });
});
