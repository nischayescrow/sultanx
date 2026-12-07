import { Test, TestingModule } from '@nestjs/testing';
import { FeedbackService } from './feedback.service';
import { FeedbackRepository } from './repositories/feedback.repository';
import { FeedbackQuestionService } from '../feedback-question/feedback-question.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';

describe('FeedbackService', () => {
  let service: FeedbackService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FeedbackService,
        { provide: FeedbackRepository, useValue: {} },
        { provide: FeedbackQuestionService, useValue: {} },
        { provide: RedisService, useValue: {} },
        {
          provide: LocalizationService,
          useValue: { translateByI18: jest.fn() },
        },
        {
          provide: GameSettingService,
          useValue: { getUserLang: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<FeedbackService>(FeedbackService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
