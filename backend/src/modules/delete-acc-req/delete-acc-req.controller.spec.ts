import { Test, TestingModule } from '@nestjs/testing';
import { DeleteAccReqController } from './delete-acc-req.controller';
import { DeleteAccReqService } from './delete-acc-req.service';

describe('DeleteAccReqController', () => {
  let controller: DeleteAccReqController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DeleteAccReqController],
      providers: [DeleteAccReqService],
    }).compile();

    controller = module.get<DeleteAccReqController>(DeleteAccReqController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
