import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { CustomRoomRepository } from './custom-room.repository';

/** ROOM-01 query (R13/R14): one mode as before; several modes in one `$or`. */
describe('CustomRoomRepository.listOpen', () => {
  const exec = jest.fn();
  const model = { aggregate: jest.fn(() => ({ exec })) };
  const repo = new CustomRoomRepository(model as never);
  const ACTIVE = { $in: ['waiting', 'starting', 'live'] };
  const open = {
    'members.0': { $exists: true },
    $expr: { $lt: [{ $size: '$members' }, '$capacity'] },
  };
  const pipeline = () =>
    (model.aggregate.mock.calls.at(-1) as unknown as [object[]])[0];

  beforeEach(() => {
    jest.clearAllMocks();
    exec.mockResolvedValue([]);
  });

  it('one mode: the same match as the per-mode list (no $or)', async () => {
    await repo.listOpen([{ mode: GameModeCode.DRIFT_DUEL, timed: true }], 50);
    expect(pipeline()[0]).toEqual({
      $match: { mode: GameModeCode.DRIFT_DUEL, state: 'waiting', ...open },
    });

    await repo.listOpen([{ mode: GameModeCode.DRIFT_CLUB, timed: false }], 50);
    expect(pipeline()[0]).toEqual({
      $match: { mode: GameModeCode.DRIFT_CLUB, state: ACTIVE, ...open },
    });
  });

  it('several modes (all tab): each with its own state rule, one sort and one limit', async () => {
    await repo.listOpen(
      [
        { mode: GameModeCode.DRIFT_DUEL, timed: true },
        { mode: GameModeCode.ELIMINATION, timed: true },
        { mode: GameModeCode.DRIFT_CLUB, timed: false },
      ],
      50,
    );
    const stages = pipeline();
    expect(stages[0]).toEqual({
      $match: {
        $or: [
          { mode: GameModeCode.DRIFT_DUEL, state: 'waiting' },
          { mode: GameModeCode.ELIMINATION, state: 'waiting' },
          { mode: GameModeCode.DRIFT_CLUB, state: ACTIVE },
        ],
        ...open,
      },
    });
    expect(stages).toContainEqual({ $sort: { _open: -1, createdAt: -1 } });
    expect(stages).toContainEqual({ $limit: 50 });
  });
});
