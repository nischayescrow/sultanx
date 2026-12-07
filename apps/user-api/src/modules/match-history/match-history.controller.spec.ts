import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { MatchHistoryController } from './match-history.controller';
import { MatchHistoryService } from './match-history.service';

const USER_ID = '507f1f77bcf86cd799439011';
const MATCH_ID = '507f1f77bcf86cd799439012';

describe('MatchHistoryController', () => {
  let controller: MatchHistoryController;

  const service = {
    findById: jest.fn().mockResolvedValue({ _id: MATCH_ID }),
    findByRoomId: jest.fn().mockResolvedValue({ _id: MATCH_ID }),
    create: jest.fn().mockResolvedValue({
      message: 'Match created successfully',
      match_id: MATCH_ID,
    }),
    updateById: jest.fn().mockResolvedValue({
      status: true,
      message: 'Match history updated successfully',
    }),
  };

  const req = { user: USER_ID } as unknown as FastifyRequest;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MatchHistoryController],
      providers: [{ provide: MatchHistoryService, useValue: service }],
    }).compile();

    controller = module.get<MatchHistoryController>(MatchHistoryController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('GET /match-history/find/:id delegates to service', async () => {
    await controller.findById(MATCH_ID);
    expect(service.findById).toHaveBeenCalledWith(MATCH_ID);
  });

  it('GET /match-history/room/:id delegates to service', async () => {
    await controller.findByUserId(' room-abc ');
    expect(service.findByRoomId).toHaveBeenCalledWith('room-abc');
  });

  it('POST /match-history/create forwards authenticated user + dto', async () => {
    const dto = {
      room_id: 'room-1',
      game_mode: MATCH_ID,
      started_at: new Date(),
    };

    const res = await controller.create(dto as never, req);

    expect(service.create).toHaveBeenCalledWith(USER_ID, dto);
    expect(res.match_id).toBe(MATCH_ID);
  });

  it('POST /match-history/create rejects missing auth user', () => {
    expect(() =>
      controller.create({} as never, {} as FastifyRequest),
    ).toThrow(UnauthorizedException);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('PATCH /match-history/update/:id forwards authenticated user + dto', async () => {
    const dto = { status: 1, ended_at: new Date() };

    await controller.updateById(MATCH_ID, dto as never, req);

    expect(service.updateById).toHaveBeenCalledWith(USER_ID, MATCH_ID, dto);
  });

  it('PATCH /match-history/update/:id rejects missing auth user', () => {
    expect(() =>
      controller.updateById(MATCH_ID, {} as never, {} as FastifyRequest),
    ).toThrow(UnauthorizedException);
    expect(service.updateById).not.toHaveBeenCalled();
  });
});
