import { Test, TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { UserController } from './user.controller';
import { UserService } from './user.service';

const USER_ID = '507f1f77bcf86cd799439011';

describe('UserController', () => {
  let controller: UserController;

  const service = {
    findById: jest.fn().mockResolvedValue({ data: { id: '1000000001' } }),
    search: jest.fn(),
    updateUserProfile: jest.fn(),
    deleteById: jest.fn(),
  };

  const req = { user: USER_ID } as unknown as FastifyRequest;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [{ provide: UserService, useValue: service }],
    }).compile();

    controller = module.get<UserController>(UserController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('reads the user profile for the authenticated user', async () => {
    await controller.findById(req, {});

    expect(service.findById).toHaveBeenCalledWith(
      USER_ID,
      false,
      undefined,
      undefined,
    );
  });

  it('forwards optional fields query to the service', async () => {
    await controller.findById(req, { fields: 'level,totalCoins' });

    expect(service.findById).toHaveBeenCalledWith(
      USER_ID,
      false,
      undefined,
      'level,totalCoins',
    );
  });
});
