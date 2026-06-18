import { Test, TestingModule } from '@nestjs/testing';
import { CustomRoomService } from './custom-room.service';

describe('CustomRoomService', () => {
  let service: CustomRoomService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomRoomService],
    }).compile();

    service = module.get<CustomRoomService>(CustomRoomService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
