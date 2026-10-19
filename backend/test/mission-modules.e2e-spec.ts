import { APP_GUARD } from '@nestjs/core';
import { CanActivate, ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { App } from 'supertest/types';
import { MissionController } from '../src/modules/mission/mission.controller';
import { MissionService } from '../src/modules/mission/mission.service';
import { MissionBoardService } from '../src/modules/mission/mission-board.service';
import { UserService } from '../src/modules/user/user.service';

class AllowAllGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    req.user = '507f1f77bcf86cd799439011';
    return true;
  }
}

describe('Mission modules (e2e)', () => {
  let app: NestFastifyApplication;

  const missionService = {
    findActive: jest.fn().mockResolvedValue({ data: [] }),
    findBySeasonId: jest.fn().mockResolvedValue({ data: [] }),
    findAll: jest.fn().mockResolvedValue({ data: [], total: 0 }),
    findById: jest.fn().mockResolvedValue({ data: { _id: 'm1' } }),
    create: jest.fn().mockResolvedValue({ _id: 'm1' }),
    updateById: jest.fn().mockResolvedValue({ _id: 'm1' }),
    deleteById: jest.fn().mockResolvedValue({ _id: 'm1' }),
  };

  const boardService = {
    getBoard: jest.fn().mockResolvedValue({
      daily: [],
      weekly: [],
    }),
    claimMission: jest.fn().mockResolvedValue({
      message: 'Mission reward claimed successfully!',
    }),
    seedAllUsersProgress: jest.fn().mockResolvedValue({ ok: true }),
  };

  /** AdminGuard dependency for the @AdminOnly seed route; the stub user is not an admin. */
  const userService = { isAdmin: jest.fn().mockResolvedValue(false) };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [MissionController],
      providers: [
        { provide: MissionService, useValue: missionService },
        { provide: MissionBoardService, useValue: boardService },
        { provide: UserService, useValue: userService },
        { provide: APP_GUARD, useClass: AllowAllGuard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer() as App);

  describe('missions', () => {
    it('GET /missions/board', async () => {
      const res = await http().get('/missions/board');
      expect(res.status).toBe(200);
      expect(boardService.getBoard).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439011',
      );
      expect(res.body.daily).toEqual([]);
      expect(res.body.weekly).toEqual([]);
    });

    it('POST /missions/claim', async () => {
      const res = await http()
        .post('/missions/claim')
        .send({ missionId: 101 });
      expect(res.status).toBe(200);
      expect(boardService.claimMission).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439011',
        101,
      );
    });

    it('GET /missions/seed is 403 for a non-admin', async () => {
      const res = await http().get('/missions/seed');
      expect(res.status).toBe(403);
      expect(boardService.seedAllUsersProgress).not.toHaveBeenCalled();
    });
  });
});
