import { APP_GUARD } from '@nestjs/core';
import { CanActivate, ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { App } from 'supertest/types';
import { SeasonController } from '../src/modules/season/season.controller';
import { SeasonService } from '../src/modules/season/season.service';
import { MissionController } from '../src/modules/mission/mission.controller';
import { MissionService } from '../src/modules/mission/mission.service';
import { MissionBoardService } from '../src/modules/mission/mission-board.service';
import { MissionProgressController } from '../src/modules/mission-progress/mission-progress.controller';
import { MissionProgressService } from '../src/modules/mission-progress/mission-progress.service';
import { MissionProgressTransactionController } from '../src/modules/mission-progress-transactions/mission-progress-transaction.controller';
import { MissionProgressTransactionService } from '../src/modules/mission-progress-transactions/mission-progress-transaction.service';

class AllowAllGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    req.user = '507f1f77bcf86cd799439011';
    return true;
  }
}

describe('Mission modules (e2e)', () => {
  let app: NestFastifyApplication;

  const seasonService = {
    findActive: jest.fn().mockResolvedValue({ data: [{ seasonId: 1 }] }),
    findAll: jest.fn().mockResolvedValue({ data: [], total: 0 }),
    findById: jest.fn().mockResolvedValue({ data: { _id: 's1', seasonId: 1 } }),
    findBySeasonId: jest
      .fn()
      .mockResolvedValue({ data: { _id: 's1', seasonId: 1 } }),
    create: jest.fn().mockResolvedValue({ _id: 's1', seasonId: 1 }),
    updateById: jest.fn().mockResolvedValue({ _id: 's1' }),
    deleteById: jest.fn().mockResolvedValue({ _id: 's1' }),
  };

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
  };

  const progressService = {
    findByUserAndSeason: jest
      .fn()
      .mockResolvedValue({ data: { _id: 'p1', progress: [] } }),
    findByUserId: jest.fn().mockResolvedValue({ data: [] }),
    findAll: jest.fn().mockResolvedValue({ data: [], total: 0 }),
    findById: jest.fn().mockResolvedValue({ data: { _id: 'p1' } }),
    create: jest.fn().mockResolvedValue({ _id: 'p1' }),
    updateById: jest.fn().mockResolvedValue({ _id: 'p1' }),
    replaceProgress: jest.fn().mockResolvedValue({ _id: 'p1' }),
    upsertProgressItem: jest.fn().mockResolvedValue({ _id: 'p1' }),
    deleteById: jest.fn().mockResolvedValue({ _id: 'p1' }),
  };

  const trxnService = {
    findByUserId: jest.fn().mockResolvedValue({ data: [] }),
    findByUserSeasonMission: jest.fn().mockResolvedValue({ data: { _id: 't1' } }),
    findAll: jest.fn().mockResolvedValue({ data: [], total: 0 }),
    findById: jest.fn().mockResolvedValue({ data: { _id: 't1' } }),
    create: jest.fn().mockResolvedValue({ _id: 't1' }),
    completeMission: jest
      .fn()
      .mockResolvedValue({ message: 'Mission completed successfully!' }),
    claimReward: jest
      .fn()
      .mockResolvedValue({ message: 'Mission reward claimed successfully!' }),
    updateById: jest.fn().mockResolvedValue({ _id: 't1' }),
    deleteById: jest.fn().mockResolvedValue({ _id: 't1' }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [
        SeasonController,
        MissionController,
        MissionProgressController,
        MissionProgressTransactionController,
      ],
      providers: [
        { provide: SeasonService, useValue: seasonService },
        { provide: MissionService, useValue: missionService },
        { provide: MissionBoardService, useValue: boardService },
        { provide: MissionProgressService, useValue: progressService },
        {
          provide: MissionProgressTransactionService,
          useValue: trxnService,
        },
        { provide: APP_GUARD, useClass: AllowAllGuard },
      ],
    })
      .compile();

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

  describe('seasons', () => {
    it('GET /seasons/list', async () => {
      const res = await http().get('/seasons/list');
      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
    });

    it('GET /seasons/find/:id', async () => {
      const res = await http().get('/seasons/find/s1');
      expect(res.status).toBe(200);
      expect(seasonService.findById).toHaveBeenCalledWith('s1');
    });

    it('POST /seasons/create', async () => {
      const res = await http().post('/seasons/create').send({
        seasonId: 1,
        name: { en: 'S1' },
        startDate: '2026-01-01',
        endDate: '2026-03-01',
      });
      expect(res.status).toBe(201);
    });
  });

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
  });

  describe('mission-progress', () => {
    it('GET /mission-progress/list/:userId/season/:seasonId', async () => {
      const res = await http().get(
        '/mission-progress/list/507f1f77bcf86cd799439011/season/1',
      );
      expect(res.status).toBe(200);
      expect(progressService.findByUserAndSeason).toHaveBeenCalled();
    });

    it('GET /mission-progress/find/:id', async () => {
      const res = await http().get('/mission-progress/find/p1');
      expect(res.status).toBe(200);
    });
  });

  describe('mission-progress-transactions', () => {
    it('POST /mission-progress-transactions/complete', async () => {
      const res = await http()
        .post('/mission-progress-transactions/complete')
        .send({
          userId: '507f1f77bcf86cd799439011',
          seasonId: 1,
          missionId: 101,
        });
      expect(res.status).toBe(200);
      expect(res.body.message).toContain('completed');
      expect(trxnService.completeMission).toHaveBeenCalled();
    });

    it('POST /mission-progress-transactions/claim', async () => {
      const res = await http()
        .post('/mission-progress-transactions/claim')
        .send({
          userId: '507f1f77bcf86cd799439011',
          seasonId: 1,
          missionId: 101,
        });
      expect(res.status).toBe(200);
      expect(res.body.message).toContain('claimed');
      expect(trxnService.claimReward).toHaveBeenCalled();
    });

    it('GET /mission-progress-transactions/list/:userId', async () => {
      const res = await http().get(
        '/mission-progress-transactions/list/507f1f77bcf86cd799439011',
      );
      expect(res.status).toBe(200);
    });

    it('GET /mission-progress-transactions/find/:id', async () => {
      const res = await http().get('/mission-progress-transactions/find/t1');
      expect(res.status).toBe(200);
    });
  });
});
