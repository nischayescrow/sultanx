import { Test, TestingModule } from '@nestjs/testing';
import { DeleteAccReqService } from './delete-acc-req.service';

describe('DeleteAccReqService', () => {
  let service: DeleteAccReqService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DeleteAccReqService],
    }).compile();

    service = module.get<DeleteAccReqService>(DeleteAccReqService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
