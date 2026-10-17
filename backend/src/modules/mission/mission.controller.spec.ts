import { MissionController } from './mission.controller';
import { MissionService } from './mission.service';
import { MissionBoardService } from './mission-board.service';
import { Test, TestingModule } from '@nestjs/testing';
import { UserService } from '../user/user.service';

describe('MissionController', () => {
  let controller: MissionController;

  const mockService = {
    findActive: jest.fn(),
    findBySeasonId: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updateById: jest.fn(),
    deleteById: jest.fn(),
  };

  const mockBoard = {
    getBoard: jest.fn(),
    claimMission: jest.fn(),
    seedAllUsersProgress: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MissionController],
      providers: [
        { provide: MissionService, useValue: mockService },
        { provide: MissionBoardService, useValue: mockBoard },
        { provide: UserService, useValue: { isAdmin: jest.fn() } },
      ],
    }).compile();

    controller = module.get(MissionController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getBoard requires auth user', async () => {
    await expect(() =>
      controller.getBoard({} as never),
    ).toThrow();
  });

  it('getBoard delegates to board service', async () => {
    mockBoard.getBoard.mockResolvedValueOnce({
      daily: [],
      weekly: [],
    });
    const res = await controller.getBoard({ user: 'u1' } as never);
    expect(mockBoard.getBoard).toHaveBeenCalledWith('u1');
    expect(res.daily).toEqual([]);
  });
});
