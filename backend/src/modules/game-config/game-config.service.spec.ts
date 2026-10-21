import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuditService } from '@/modules/audit/audit.service';
import type { RedisService } from '@/modules/redis/redis.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import type { UserService } from '@/modules/user/user.service';
import { CONFIG_REGISTRY } from './driftgame/config/keys/registry';
import { GameConfigService } from './game-config.service';
import type {
  ConfigEntryRepository,
  ConfigEntryRow,
} from './repositories/config-entry.repository';
import { ConfigEntryStatus } from './types/game-config.types';

/** In-memory stand-in with the repository's contract. */
class MemoryEntries {
  rows: ConfigEntryRow[] = [];

  findActive(key: string) {
    return Promise.resolve(
      this.rows.find(
        (r) => r.key === key && r.status === ConfigEntryStatus.ACTIVE,
      ) ?? null,
    );
  }
  findVersion(key: string, version: number) {
    return Promise.resolve(
      this.rows.find((r) => r.key === key && r.version === version) ?? null,
    );
  }
  listVersions(key: string) {
    return Promise.resolve(
      this.rows
        .filter((r) => r.key === key)
        .sort((a, b) => b.version - a.version),
    );
  }
  activeVersions() {
    return Promise.resolve(new Map<string, ConfigEntryRow>());
  }
  insertDraft(input: {
    key: string;
    payload: unknown;
    reason?: string | null;
  }) {
    const version =
      Math.max(
        0,
        ...this.rows.filter((r) => r.key === input.key).map((r) => r.version),
      ) + 1;
    const row = {
      _id: `${input.key}-${version}`,
      key: input.key,
      version,
      status: ConfigEntryStatus.DRAFT,
      payload: input.payload,
      reason: input.reason ?? null,
    } as unknown as ConfigEntryRow;
    this.rows.push(row);
    return Promise.resolve(row);
  }
  activate(input: { key: string; version: number; at: Date }) {
    const previous =
      this.rows.find(
        (r) => r.key === input.key && r.status === ConfigEntryStatus.ACTIVE,
      ) ?? null;
    if (previous) {
      previous.status = ConfigEntryStatus.RETIRED;
      previous.retiredAt = input.at;
    }
    const current = this.rows.find(
      (r) => r.key === input.key && r.version === input.version,
    )!;
    current.status = ConfigEntryStatus.ACTIVE;
    current.activatedAt = input.at;
    return Promise.resolve({ previous: previous && { ...previous }, current });
  }
}

const setup = (env: Record<string, string> = {}) => {
  const entries = new MemoryEntries();
  const redis = {
    del: jest.fn(() => Promise.resolve(1)),
    publishRaw: jest.fn(() => Promise.resolve(1)),
  };
  const audit = { record: jest.fn(() => Promise.resolve()) };
  const users = { findBriefByIds: jest.fn(() => Promise.resolve([])) };
  const service = new GameConfigService(
    entries as unknown as ConfigEntryRepository,
    redis as unknown as RedisService,
    audit as unknown as AuditService,
    { get: (k: string) => env[k] } as unknown as ConfigService,
    users as unknown as UserService,
  );
  return { service, entries, redis, audit };
};

const lobby = (botFill: number) => ({
  ...structuredClone(CONFIG_REGISTRY.lobby.defaults),
  bot_fill_wait_s: botFill,
});

const liveOps = { actorId: null, role: UserRole.LIVE_OPS, reason: 'test' };

describe('GameConfigService', () => {
  it('drafts, activates, audits and tells DriftGame', async () => {
    const { service, entries, redis, audit } = setup();
    await service.createDraft('lobby', lobby(20), liveOps);
    await service.activate('lobby', 1, liveOps);
    await service.createDraft('lobby', lobby(25), liveOps);
    await service.activate('lobby', 2, liveOps);

    const active = entries.rows.filter(
      (r) => r.key === 'lobby' && r.status === ConfigEntryStatus.ACTIVE,
    );
    expect(active.map((r) => r.version)).toEqual([2]);
    expect(entries.rows.find((r) => r.version === 1)?.status).toBe(
      ConfigEntryStatus.RETIRED,
    );
    expect(audit.record).toHaveBeenCalledTimes(4);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        target: 'config:lobby',
        before: expect.objectContaining({ version: 1 }) as unknown,
        after: expect.objectContaining({ version: 2 }) as unknown,
        reason: 'test',
      }),
    );
    expect(redis.del).toHaveBeenLastCalledWith('config:active:lobby');
    expect(redis.publishRaw).toHaveBeenLastCalledWith(
      'config:changed',
      '{"key":"lobby","version":2}',
    );
  });

  it('rolls back by activating an older version', async () => {
    const { service, entries } = setup();
    await service.createDraft('lobby', lobby(20), liveOps);
    await service.activate('lobby', 1, liveOps);
    await service.createDraft('lobby', lobby(25), liveOps);
    await service.activate('lobby', 2, liveOps);
    await service.activate('lobby', 1, liveOps);
    expect(
      entries.rows.find((r) => r.status === ConfigEntryStatus.ACTIVE)?.version,
    ).toBe(1);
  });

  it('rejects payloads DriftGame would reject', async () => {
    const { service } = setup();
    await expect(
      service.createDraft('lobby', { ...lobby(20), scoring: {} }, liveOps),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.createDraft('lobby', lobby(-1), liveOps),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces DriftGame editors per key', async () => {
    const { service } = setup();
    await expect(
      service.createDraft('scoring', CONFIG_REGISTRY.scoring.defaults, liveOps),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.createDraft('lobby', lobby(20), {
        role: UserRole.SUPPORT,
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.createDraft('scoring', CONFIG_REGISTRY.scoring.defaults, {
        role: UserRole.DESIGN,
      }),
    ).resolves.toMatchObject({ data: { version: 1 } });
    await expect(
      service.createDraft('ab', CONFIG_REGISTRY.ab.defaults, {
        role: UserRole.ADMIN,
      }),
    ).resolves.toBeDefined();
  });

  it('keeps maintenance and version policy read-only', async () => {
    const { service } = setup();
    await expect(
      service.createDraft('maintenance', CONFIG_REGISTRY.maintenance.defaults, {
        role: UserRole.ADMIN,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('applies the Prosperity step limit', async () => {
    const { service } = setup();
    const statement = { en: 'Treasury update', ar: 'تحديث الخزينة' };
    const payload = (index: number) => ({
      ...structuredClone(CONFIG_REGISTRY.prosperity.defaults),
      changes: [
        {
          index,
          effective_from: new Date().toISOString(),
          emergency: true,
          statement,
          disclosure: statement,
        },
      ],
    });
    await expect(
      service.createDraft('prosperity', payload(1.1), {
        role: UserRole.DESIGN,
      }),
    ).rejects.toMatchObject({
      response: { code: 'PROSPERITY_STEP_TOO_LARGE' },
    });
    await expect(
      service.createDraft('prosperity', payload(1.05), {
        role: UserRole.DESIGN,
      }),
    ).resolves.toBeDefined();
  });

  it('404s unknown keys and versions', async () => {
    const { service } = setup();
    await expect(service.getKey('nope')).rejects.toThrow(NotFoundException);
    await expect(service.activate('lobby', 9, liveOps)).rejects.toThrow(
      NotFoundException,
    );
  });
});
