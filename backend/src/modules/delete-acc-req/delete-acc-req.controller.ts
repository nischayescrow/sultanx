import { Controller } from '@nestjs/common';
import { DeleteAccReqService } from './delete-acc-req.service';

@Controller('delete-acc-req')
export class DeleteAccReqController {
  constructor(private readonly deleteAccReqService: DeleteAccReqService) {}
}
