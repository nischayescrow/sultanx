import { CrewMemberService } from './crew-member.service';
import { CrewRole } from './schemas/crew-member.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { UserLiveStatus } from '../user/schemas/user.schema';

describe('CrewMemberService online board', () => {
  const memberRepo = {
    findByUserId: jest.fn(),
    findByCrewId: jest.fn(),
  };
  const userService = {
    getUsersWithEqpInventory: jest.fn(),
    findIdentityByIds: jest.fn(),
  };
  const gameSettingService = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };
  const redisService = {
    getConnectedUserIds: jest.fn(),
  };

  const service = new CrewMemberService(
    memberRepo as never,
    userService as never,
    gameSettingService as never,
    redisService as never,
  );

  const profile = {
    id: '1000000001',
    first_name: 'Aisha',
    last_name: '',
    equipped_avatarFrame: 1,
    equipped_nameFrame: 1,
    equipped_title: {},
    rank_text: 'SALIK',
    rank_id: 6,
    level: 18,
    picture: null,
    avatar_id: 4,
    live_status: UserLiveStatus.OFFLINE,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    memberRepo.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      userId: 'u1',
      role: CrewRole.LEADER,
    });
    memberRepo.findByCrewId.mockResolvedValue([
      { crewId: 'crew-1', userId: 'u1', role: CrewRole.LEADER },
      { crewId: 'crew-1', userId: 'u2', role: CrewRole.MEMBER },
    ]);
    userService.findIdentityByIds.mockResolvedValue([
      { userId: 'u1', playerId: '1000000001', liveStatus: UserLiveStatus.OFFLINE },
    ]);
    userService.getUsersWithEqpInventory.mockResolvedValue([profile]);
  });

  it('lists only connected members and keeps the full member count', async () => {
    redisService.getConnectedUserIds.mockResolvedValue(['u1']);

    const snapshot = await service.buildSnapshot('u1');

    expect(snapshot).toEqual({
      crewId: 'crew-1',
      onlineCount: 1,
      memberCount: 2,
      members: [
        expect.objectContaining({
          id: '1000000001',
          userId: 'u1',
          role: CrewRole.LEADER,
          online: true,
          live_status: UserLiveStatus.ONLINE,
        }),
      ],
    });
    expect(userService.getUsersWithEqpInventory).toHaveBeenCalledWith(
      ['u1'],
      Language.ENGLISH,
    );
  });
});
