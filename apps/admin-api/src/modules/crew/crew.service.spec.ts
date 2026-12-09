import { HttpException } from '@nestjs/common';
import type { GameApiService } from '@/modules/game-api/game-api.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewVisibility } from './schemas/crew.schema';
import { CrewMemberAction } from './dto/crew.dto';
import { CrewService } from './crew.service';

/**
 * EV-025 (Ashish FINAL 2026-12-08): the admin panel's crew membership changes
 * go through DriftGame's crew service (it sends the crew event, source
 * `admin`), with the staff member's own token; nothing is written here.
 */
describe('admin crew changes through the game', () => {
  const game = { post: jest.fn(), delete: jest.fn() };
  const crewRepo = {
    findById: jest.fn(),
    create: jest.fn(),
    deleteById: jest.fn(),
    updateById: jest.fn(),
    setLeaderId: jest.fn(),
    decrementMemberCount: jest.fn(),
  };
  const crewMemberService = {
    findByUserId: jest.fn(),
    setRole: jest.fn(),
    removeMember: jest.fn(),
    addLeader: jest.fn(),
    deleteByCrewId: jest.fn(),
    countOfficers: jest.fn().mockResolvedValue(0),
  };
  const crewSeasonScoreService = {
    ensure: jest.fn(),
    deleteByCrewId: jest.fn(),
  };
  const crewConfigService = {
    getActive: jest.fn().mockResolvedValue({ maxOfficers: 3 }),
  };
  const userService = { findByPlayerId: jest.fn() };
  const redisService = { del: jest.fn(), delLangKeys: jest.fn() };
  const service = new CrewService(
    crewRepo as never,
    crewConfigService as never,
    crewMemberService as never,
    crewSeasonScoreService as never,
    {} as never,
    userService as never,
    redisService as never,
    game as unknown as GameApiService,
  );
  const token = 'Bearer t';
  const crewId = '6b100028898109c4b8d13866';

  beforeEach(() => {
    jest.clearAllMocks();
    game.post.mockResolvedValue({
      message: 'Crew created successfully',
      id: crewId,
    });
    game.delete.mockResolvedValue({ message: 'ok' });
  });

  const noLocalWrites = () => {
    for (const fn of [
      crewRepo.create,
      crewRepo.deleteById,
      crewRepo.decrementMemberCount,
      crewMemberService.addLeader,
      crewMemberService.removeMember,
      crewMemberService.deleteByCrewId,
      crewSeasonScoreService.ensure,
      crewSeasonScoreService.deleteByCrewId,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  };

  it('create with a leader: POST /crew/admin with the form and the staff token', async () => {
    const dto = {
      name: 'Desert Kings',
      tag: 'DKNG',
      emblemId: 3,
      visibility: CrewVisibility.PUBLIC,
      leaderPlayerId: '1000000007',
    };

    await expect(service.create(dto, token)).resolves.toEqual({
      message: 'Crew created successfully',
      id: crewId,
    });
    expect(game.post).toHaveBeenCalledWith('/crew/admin', token, dto);
    noLocalWrites();
  });

  it('delete: DELETE /crew/admin/:id', async () => {
    await expect(service.deleteById(crewId, token)).resolves.toEqual({
      message: 'Crew deleted successfully',
    });
    expect(game.delete).toHaveBeenCalledWith(`/crew/admin/${crewId}`, token);
    noLocalWrites();
  });

  it('remove member: DELETE /crew/admin/:id/members/:playerId', async () => {
    await expect(
      service.update(
        crewId,
        { playerId: '1000000002', memberAction: CrewMemberAction.REMOVE },
        token,
      ),
    ).resolves.toEqual({ message: 'Crew member updated successfully' });
    expect(game.delete).toHaveBeenCalledWith(
      `/crew/admin/${crewId}/members/1000000002`,
      token,
    );
    expect(crewRepo.findById).not.toHaveBeenCalled();
    noLocalWrites();
  });

  it("the game's refusal reaches the admin panel unchanged", async () => {
    game.delete.mockRejectedValueOnce(
      new HttpException(
        { message: 'Transfer leadership before removing the leader' },
        400,
      ),
    );

    await expect(
      service.update(
        crewId,
        { playerId: '1000000001', memberAction: CrewMemberAction.REMOVE },
        token,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('promote stays here (no membership change, no event)', async () => {
    crewRepo.findById.mockResolvedValue({ _id: crewId, leaderId: 'user-1' });
    userService.findByPlayerId.mockResolvedValue({ _id: 'user-2' });
    crewMemberService.findByUserId.mockResolvedValue({
      crewId,
      role: CrewRole.MEMBER,
    });

    await service.update(
      crewId,
      { playerId: '1000000002', memberAction: CrewMemberAction.PROMOTE },
      token,
    );

    expect(crewMemberService.setRole).toHaveBeenCalledWith(
      'user-2',
      CrewRole.OFFICER,
    );
    expect(game.post).not.toHaveBeenCalled();
    expect(game.delete).not.toHaveBeenCalled();
  });
});
