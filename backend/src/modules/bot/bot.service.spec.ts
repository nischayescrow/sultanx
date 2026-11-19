import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BOT_SKILL_DEFAULTS } from '@/modules/config/keys/bot-skill.schema';
import { ScoringService } from '@/modules/scoring/scoring.service';
import { botPlateText } from './bot-plate';
import { BotService } from './bot.service';

describe('BotService (BF8: bot plates, bot skill from server config)', () => {
  const FAST = {
    kmh: [158, 158] as [number, number],
    deg: [85, 85] as [number, number],
    drift_s: [120, 120] as [number, number],
    gap_s: [1, 1] as [number, number],
  };

  function make(resolve: (snap: string, key: string) => Promise<unknown>) {
    let n = 0;
    const repo = {
      leaseOne: jest.fn(async () => ({
        userId: new Types.ObjectId(),
        n: n++,
      })),
      insertLeased: jest.fn(),
    };
    const users = {
      findLeanById: jest.fn(async () => ({
        playerId: '1234567890',
        firstName: 'Player#0000001',
      })),
    };
    const config = { resolve: jest.fn(resolve) };
    const svc = new BotService(
      repo as never,
      new ScoringService(),
      { now: () => new Date('2026-11-18T12:00:00Z') } as never,
      config as never,
      users as never,
      {} as never,
    );
    return { svc, config };
  }

  it('gives every leased bot its own shop-style plate (Number Plate #30)', async () => {
    const { svc } = make(async () => BOT_SKILL_DEFAULTS);
    const bots = await svc.leaseForMatch(
      new Types.ObjectId(),
      [1, 2, 3, 4],
      'saqr',
      new Date('2026-11-18T12:10:00Z'),
    );
    expect(bots).toHaveLength(4);
    const texts = bots.map(
      (b) => `${b.plate.country}:${botPlateText(b.plate)}`,
    );
    expect(new Set(texts).size).toBe(4);
    for (const b of bots)
      expect(botPlateText(b.plate)).toMatch(/^[A-Z] \d{5}$/);
  });

  it('reads the rank band from the snapshot the match pinned (Game Modes #40)', async () => {
    const { svc, config } = make(async () => ({
      ...BOT_SKILL_DEFAULTS,
      fursan: FAST,
    }));
    expect(await svc.skillFor('cfg_1', 'fursan')).toEqual(FAST);
    expect(config.resolve).toHaveBeenCalledWith('cfg_1', 'bot_skill');
    expect(await svc.skillFor('cfg_1', 'salik')).toEqual(
      BOT_SKILL_DEFAULTS.salik,
    );
  });

  it('falls back to the built-in defaults when the snapshot cannot be read', async () => {
    const { svc } = make(async () => {
      throw new NotFoundException('Config snapshot cfg_x not found');
    });
    expect(await svc.skillFor('cfg_x', 'malik')).toEqual(
      BOT_SKILL_DEFAULTS.malik,
    );
  });

  it('drives the trace with the configured envelope; the scorer is unchanged', async () => {
    const { svc } = make(async () => ({
      ...BOT_SKILL_DEFAULTS,
      fursan: FAST,
    }));
    const skill = await svc.skillFor('cfg_1', 'fursan');
    // 158 km/h × 85° nearly all match long: at most 40 pts × 2.5 = 100 pts/s (canonical table)
    const perSecond = svc.tracePointsPerSecond(1, skill, 120);
    expect(perSecond).toHaveLength(120);
    expect(perSecond[119]).toBeLessThanOrEqual(12_000);
    expect(perSecond[119]).toBeGreaterThan(10_000);
    const defaults = svc.tracePointsPerSecond(
      1,
      BOT_SKILL_DEFAULTS.fursan,
      120,
    );
    expect(defaults[119]).toBeLessThan(perSecond[119]);
  });
});
