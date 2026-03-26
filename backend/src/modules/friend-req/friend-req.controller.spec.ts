import { Test, TestingModule } from '@nestjs/testing';
import { FriendReqController } from './friend-req.controller';
import { FriendReqService } from './friend-req.service';

describe('FriendReqController', () => {
  let controller: FriendReqController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FriendReqController],
      providers: [FriendReqService],
    }).compile();

    controller = module.get<FriendReqController>(FriendReqController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
