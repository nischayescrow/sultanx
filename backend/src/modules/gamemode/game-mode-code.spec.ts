import { NotFoundException } from '@nestjs/common';
import { GamemodeService } from './gamemode.service';
import {
  GameModeCode,
  gameModeCodeForIdentity,
  isGameModeCode,
  legacyIdentitiesForCode,
} from './types/game-mode-code';

type MigrationDoc = Record<string, unknown>;
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261017120000-gameModeCodes.js') as Migration;

/** Minimal in-memory stand-in for the collection calls the migration makes. */
function fakeDb(docs: MigrationDoc[]) {
  const indexes: { name: string }[] = [{ name: '_id_' }];
  const matches = (doc: MigrationDoc, filter: MigrationDoc) =>
    Object.entries(filter).every(([key, cond]) => {
      if (cond && typeof cond === 'object' && '$exists' in cond) {
        return key in doc === (cond as { $exists: boolean }).$exists;
      }
      return doc[key] === cond;
    });

  const collection = {
    updateMany: jest.fn(
      async (
        filter: MigrationDoc,
        update: { $set?: MigrationDoc; $unset?: MigrationDoc },
      ) => {
        for (const doc of docs) {
          if (!matches(doc, filter)) continue;
          Object.assign(doc, update.$set ?? {});
          for (const key of Object.keys(update.$unset ?? {})) delete doc[key];
        }
      },
    ),
    indexes: jest.fn(async () => [...indexes]),
    createIndex: jest.fn(async (_keys: unknown, opts: { name: string }) => {
      indexes.push({ name: opts.name });
    }),
    dropIndex: jest.fn(async (name: string) => {
      const at = indexes.findIndex((idx) => idx.name === name);
      if (at < 0) {
        throw Object.assign(new Error('index not found'), {
          codeName: 'IndexNotFound',
        });
      }
      indexes.splice(at, 1);
    }),
  };

  return { db: { collection: () => collection }, collection, indexes };
}

describe('GameModeCode mapping (Handoff D8)', () => {
  it('maps every legacy identity to a canonical code', () => {
    expect(gameModeCodeForIdentity('DriftDual')).toBe(GameModeCode.DRIFT_DUEL);
    expect(gameModeCodeForIdentity('Eliminate')).toBe(GameModeCode.ELIMINATION);
    expect(gameModeCodeForIdentity('FreeToPlay')).toBe(GameModeCode.DRIFT_CLUB);
    expect(gameModeCodeForIdentity('Training')).toBe(GameModeCode.TRAINING);
    expect(gameModeCodeForIdentity('Dune')).toBeUndefined();
    expect(gameModeCodeForIdentity(undefined)).toBeUndefined();
  });

  it('reserves post-launch codes', () => {
    expect(isGameModeCode('royal_chase')).toBe(true);
    expect(isGameModeCode('dhc_mini')).toBe(true);
    expect(isGameModeCode('dhc_long')).toBe(true);
    expect(isGameModeCode('DriftDual')).toBe(false);
    expect(legacyIdentitiesForCode(GameModeCode.ROYAL_CHASE)).toEqual([]);
  });
});

describe('20261017120000-gameModeCodes migration', () => {
  it('backfills codes, is idempotent, and reverts cleanly', async () => {
    const docs: MigrationDoc[] = [
      { identity: 'DriftDual' },
      { identity: 'Eliminate' },
      { identity: 'FreeToPlay' },
      { identity: 'Dune' },
    ];
    const { db, indexes } = fakeDb(docs);

    await migration.up(db);
    await migration.up(db);

    expect(docs).toEqual([
      { identity: 'DriftDual', code: 'drift_duel' },
      { identity: 'Eliminate', code: 'elimination' },
      { identity: 'FreeToPlay', code: 'drift_club' },
      { identity: 'Dune' },
    ]);
    expect(indexes.filter((idx) => idx.name === 'code_1_unique')).toHaveLength(
      1,
    );

    await migration.down(db);
    await migration.down(db);

    expect(docs).toEqual([
      { identity: 'DriftDual' },
      { identity: 'Eliminate' },
      { identity: 'FreeToPlay' },
      { identity: 'Dune' },
    ]);
    expect(indexes.some((idx) => idx.name === 'code_1_unique')).toBe(false);
  });
});

describe('GamemodeService code lookups', () => {
  function build(overrides: {
    findOneByCode?: jest.Mock;
    findByIdentity?: jest.Mock;
    findAll?: jest.Mock;
  }) {
    const repo = {
      findOneByCode: overrides.findOneByCode ?? jest.fn(async () => null),
      findByIdentity: overrides.findByIdentity ?? jest.fn(),
      findAll:
        overrides.findAll ?? jest.fn(async () => ({ data: [], total: 0 })),
      findById: jest.fn(),
    };
    const redis = {
      get: jest.fn(async () => null),
      set: jest.fn(async () => undefined),
    };
    const gameSettings = { getUserLang: jest.fn(async () => 'en') };
    const localization = {
      translate: jest.fn((text: unknown) => String(text)),
    };
    const service = new GamemodeService(
      repo as never,
      gameSettings as never,
      redis as never,
      localization as never,
    );
    return { service, repo };
  }

  it('finds by stored code first', async () => {
    const doc = { _id: 'a', identity: 'DriftDual', code: 'drift_duel' };
    const { service, repo } = build({
      findOneByCode: jest.fn(async () => doc),
    });
    await expect(service.findByCode(GameModeCode.DRIFT_DUEL)).resolves.toBe(
      doc,
    );
    expect(repo.findByIdentity).not.toHaveBeenCalled();
  });

  it('falls back to the legacy identity before the migration runs', async () => {
    const doc = { _id: 'b', identity: 'Eliminate' };
    const { service } = build({ findByIdentity: jest.fn(async () => doc) });
    await expect(service.findByCode(GameModeCode.ELIMINATION)).resolves.toBe(
      doc,
    );
  });

  it('returns 404 for a code with no document and no legacy identity', async () => {
    const { service } = build({});
    await expect(
      service.findByCode(GameModeCode.ROYAL_CHASE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('adds `code` to the lobby list without changing existing keys', async () => {
    const { service } = build({
      findAll: jest.fn(async () => ({
        data: [
          {
            _id: 'c',
            name: 'Drift Duel',
            identity: 'DriftDual',
            purpose: 'p',
            map: 'Desert Road',
            players: 2,
            sessionTime: 2,
          },
        ],
        total: 1,
      })),
    });
    const res = await service.findAll(false);
    expect(res.data[0]).toEqual({
      id: 'c',
      name: 'Drift Duel',
      identity: 'DriftDual',
      code: 'drift_duel',
      purpose: 'p',
      map: 'Desert Road',
      players: 2,
      sessionTime: 2,
    });
  });
});
