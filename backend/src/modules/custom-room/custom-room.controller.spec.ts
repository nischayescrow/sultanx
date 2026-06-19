import { Test, TestingModule } from '@nestjs/testing';
import { CustomRoomController } from './custom-room.controller';
import { CustomRoomService } from './custom-room.service';

describe('CustomRoomController', () => {
  let controller: CustomRoomController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CustomRoomController],
      providers: [CustomRoomService],
    }).compile();

    controller = module.get<CustomRoomController>(CustomRoomController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
