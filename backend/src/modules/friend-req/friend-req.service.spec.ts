import { Test, TestingModule } from '@nestjs/testing';
import { FriendReqService } from './friend-req.service';

describe('FriendReqService', () => {
  let service: FriendReqService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [FriendReqService],
    }).compile();

    service = module.get<FriendReqService>(FriendReqService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
