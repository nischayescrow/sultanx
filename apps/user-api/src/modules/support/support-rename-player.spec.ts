import { HttpException } from '@nestjs/common';
import { SupportRenameService } from './support-rename.service';
import { RenameCardSource } from '../rename-card/schemas/rename-card-credit.schema';

/** BF34a #10 · ADM-17b Grant Rename Card by player (reason + idempotency key). */
describe('SupportRenameService.grantToPlayer', () => {
  const USER = '64b000000000000000000002';
  const STAFF = '64b000000000000000000009';
  const stack = { add: jest.fn(), count: jest.fn() };
  const users = { findPlayerByPlayerId: jest.fn() };
  let service: SupportRenameService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SupportRenameService(
      {} as never,
      stack as never,
      {} as never,
      users as never,
      {} as never,
      {} as never,
      {} as never,
    );
    users.findPlayerByPlayerId.mockResolvedValue({ _id: USER });
    stack.add.mockResolvedValue(true);
    stack.count.mockResolvedValue(2);
  });

  it('grants one card with the reason, keyed by player + idempotency key', async () => {
    const res = await service.grantToPlayer(
      '4829105736',
      STAFF,
      'key-1',
      '  Lost card after crash  ',
    );
    expect(stack.add).toHaveBeenCalledWith({
      userId: USER,
      qty: 1,
      source: RenameCardSource.SUPPORT,
      ref: 'support:player:4829105736:key-1',
      staffId: STAFF,
      reason: 'Lost card after crash',
    });
    expect(res.data).toEqual({
      player_id: '4829105736',
      granted: true,
      rename_cards: 2,
    });
  });

  it('a repeated key grants nothing more', async () => {
    stack.add.mockResolvedValue(false);
    const res = await service.grantToPlayer(
      '4829105736',
      STAFF,
      'key-1',
      'again',
    );
    expect(res.data.granted).toBe(false);
  });

  it('unknown or malformed Player IDs are 404 PLAYER_NOT_FOUND', async () => {
    users.findPlayerByPlayerId.mockResolvedValueOnce(null);
    for (const id of ['4829105736', 'abc']) {
      const err = await service
        .grantToPlayer(id, STAFF, 'k', 'reason')
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(404);
      expect(
        ((err as HttpException).getResponse() as { code: string }).code,
      ).toBe('PLAYER_NOT_FOUND');
    }
    expect(users.findPlayerByPlayerId).toHaveBeenCalledTimes(1);
    expect(stack.add).not.toHaveBeenCalled();
  });
});
