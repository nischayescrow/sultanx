import { Logger } from '@nestjs/common';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import { RankSeasonService } from './rank-season.service';
import { SeasonService } from './season.service';
import type { SeasonRepository } from './repositories/season.repository';
import type { RedisService } from '../redis/redis.service';

/** Instant for a wall-clock time in Asia/Riyadh (UTC+3, no DST). */
const riyadh = (iso: string) => new Date(`${iso}+03:00`);

describe('RankSeasonService (BF21: rank season = season_calendar)', () => {
  const clock = new ClockService();
  const config = {
    get: jest.fn().mockResolvedValue(SEASON_CALENDAR_DEFAULTS),
  };
  /** Admin `seasons` rows (missions), served from the Redis active list. */
  let adminRows: object[] = [];
  const redis = {
    get: jest.fn(async () => JSON.stringify(adminRows)),
    set: jest.fn(),
  };
  const legacy = new SeasonService(
    {} as SeasonRepository,
    redis as unknown as RedisService,
  );
  const service = new RankSeasonService(
    config as unknown as RemoteConfigService,
    clock,
    legacy,
  );
  beforeEach(() => {
    adminRows = [];
  });

  afterEach(() => jest.restoreAllMocks());

  it('pre-launch (before Jan 2027) is Season 1 from the epoch', async () => {
    const at = riyadh('2026-11-28T12:00:00');
    expect(await service.seasonIdAt(at)).toBe(1);
    const season = await service.seasonAt(at);
    expect(season.preLaunch).toBe(true);
    expect(season.startDate).toEqual(new Date(0));
    expect(season.endsAt).toEqual(riyadh('2027-02-01T00:00:00'));
  });

  it('#16: the reset is 00:00 Asia/Riyadh on the 1st', async () => {
    expect(await service.seasonIdAt(riyadh('2027-01-31T23:59:59'))).toBe(1);
    expect(await service.seasonIdAt(riyadh('2027-02-01T00:00:00'))).toBe(2);
    // Season 2 is the 2-month Ramadan season (Feb–Mar).
    expect(await service.seasonIdAt(riyadh('2027-03-31T23:59:59'))).toBe(2);
    expect(await service.seasonIdAt(riyadh('2027-04-01T00:00:00'))).toBe(3);
  });

  it('season views carry name, end instant and last instant', async () => {
    const s1 = await service.bySeasonId(1);
    expect(s1.preLaunch).toBe(false);
    expect(s1.startDate).toEqual(riyadh('2027-01-01T00:00:00'));
    expect(s1.endsAt).toEqual(riyadh('2027-02-01T00:00:00'));
    expect(s1.endDate.getTime()).toBe(s1.endsAt.getTime() - 1);
    expect(s1.name.en).toBeTruthy();
    expect(await service.bounds(2)).toEqual({
      start: riyadh('2027-02-01T00:00:00'),
      end: riyadh('2027-04-01T00:00:00'),
    });
  });

  it('start-up guard: warns in the last listed season, errors past the list, never throws', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();

    jest.spyOn(clock, 'now').mockReturnValue(riyadh('2027-04-15T12:00:00'));
    expect((await service.coverage()).inLastListed).toBe(true);
    await service.onApplicationBootstrap();
    expect(warn).toHaveBeenCalledTimes(1);

    jest.spyOn(clock, 'now').mockReturnValue(riyadh('2028-06-15T12:00:00'));
    expect((await service.coverage()).pastList).toBe(true);
    await service.onApplicationBootstrap();
    expect(error).toHaveBeenCalledTimes(1);

    config.get.mockRejectedValueOnce(new Error('down'));
    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(2);
  });

  describe('§95.24: seasons (missions) vs season_calendar (rank)', () => {
    // Admin rows as stored: start 00:00 Riyadh, end 23:59:59 Riyadh on the last day.
    const s1 = {
      seasonId: 1,
      isActive: true,
      startDate: riyadh('2027-01-01T00:00:00').toISOString(),
      endDate: riyadh('2027-01-31T23:59:59').toISOString(),
    };
    const ramadan = {
      seasonId: 2,
      isActive: true,
      startDate: riyadh('2027-02-01T00:00:00').toISOString(),
      endDate: riyadh('2027-03-31T23:59:59').toISOString(),
    };
    let error: jest.SpyInstance;
    beforeEach(() => {
      error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      jest.spyOn(Logger.prototype, 'log').mockImplementation();
      jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      adminRows = [ramadan, s1]; // findActive order: startDate desc
    });

    it('an active future Ramadan row is not current before 1 Feb (start check)', async () => {
      expect(
        await legacy.currentSeason(riyadh('2027-01-31T23:59:59')),
      ).toMatchObject({ seasonId: 1 });
      expect(
        await legacy.currentSeason(riyadh('2027-02-01T00:00:00')),
      ).toMatchObject({ seasonId: 2 });
    });

    it('matching rows: no error in Season 1 or the Ramadan season', async () => {
      expect(
        await service.checkLegacyMatch(riyadh('2027-01-15T12:00:00')),
      ).toEqual([]);
      expect(
        await service.checkLegacyMatch(riyadh('2027-03-31T23:00:00')),
      ).toEqual([]);
      expect(error).not.toHaveBeenCalled();
    });

    it('a different end day logs at error level (dev S1 open until 2099)', async () => {
      adminRows = [{ ...s1, endDate: '2099-12-31T23:59:59.000Z' }];
      const diffs = await service.checkLegacyMatch(
        riyadh('2027-01-15T12:00:00'),
      );
      expect(diffs).toEqual(['end 21000101 vs 20270131 (Riyadh day)']);
      expect(error).toHaveBeenCalledTimes(1);
    });

    it('a different start day or season id logs at error level', async () => {
      adminRows = [
        { ...ramadan, startDate: riyadh('2027-02-02T00:00:00').toISOString() },
        s1,
      ];
      expect(
        await service.checkLegacyMatch(riyadh('2027-02-10T12:00:00')),
      ).toEqual(['start 20270202 vs 20270201 (Riyadh day)']);
      adminRows = [{ ...ramadan, seasonId: 7 }, s1];
      expect(
        await service.checkLegacyMatch(riyadh('2027-02-10T12:00:00')),
      ).toEqual(['seasonId 7 vs 2']);
    });

    it('pre-launch compares id and end day only; no admin season: nothing here', async () => {
      adminRows = [{ ...s1, startDate: '2026-10-01T00:00:00.000Z' }];
      expect(
        await service.checkLegacyMatch(riyadh('2026-11-30T12:00:00')),
      ).toEqual([]);
      adminRows = [];
      expect(
        await service.checkLegacyMatch(riyadh('2027-01-15T12:00:00')),
      ).toEqual([]);
      expect(error).not.toHaveBeenCalled();
    });

    it('runs at start-up and never throws', async () => {
      adminRows = [{ ...s1, endDate: '2099-12-31T23:59:59.000Z' }];
      jest.spyOn(clock, 'now').mockReturnValue(riyadh('2027-01-15T12:00:00'));
      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledTimes(1);
      redis.get.mockRejectedValueOnce(new Error('down'));
      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    });
  });
});
