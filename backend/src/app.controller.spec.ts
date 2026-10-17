import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  const mockAppService = {
    getHello: jest.fn().mockResolvedValue('Hello'),
    readiness: jest.fn(),
  };

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [{ provide: AppService, useValue: mockAppService }],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('health', () => {
    it('should return healthy status payload', () => {
      const result = appController.serverHealthCheck();
      expect(result.status).toContain('Healthy');
      expect(result.timestamp).toBeDefined();
    });
  });

  describe('readiness', () => {
    it('returns ready when Mongo and Redis are up', async () => {
      mockAppService.readiness.mockResolvedValue({ mongo: true, redis: true });
      await expect(appController.readinessCheck()).resolves.toMatchObject({
        status: 'ready',
      });
    });

    it('throws 503 when a dependency is down', async () => {
      mockAppService.readiness.mockResolvedValue({ mongo: true, redis: false });
      await expect(appController.readinessCheck()).rejects.toMatchObject({
        status: 503,
      });
    });
  });

  describe('greet', () => {
    it('should call appService.getHello', async () => {
      await expect(appController.greet('en')).resolves.toBe('Hello');
      expect(mockAppService.getHello).toHaveBeenCalledWith('en');
    });
  });
});
