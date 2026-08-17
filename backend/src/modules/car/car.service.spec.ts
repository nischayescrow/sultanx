import { Test, TestingModule } from '@nestjs/testing';
import { CarService } from './car.service';
import { CarRepository } from './repository/car.repository';
import { RedisService } from '../redis/redis.service';

describe('CarService', () => {
  let service: CarService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CarService,
        {
          provide: CarRepository,
          useValue: {
            findById: jest.fn(),
            findByAssetId: jest.fn(),
            findAll: jest.fn(),
          },
        },
        {
          provide: RedisService,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<CarService>(CarService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
