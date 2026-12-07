import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '../user/user.module';
import { DeleteAccReqController } from './delete-acc-req.controller';
import { DeleteAccReqService } from './delete-acc-req.service';
import { DeleteAccReqRepository } from './repositories/delete-acc-req.repository';
import {
  DeleteAccReq,
  DeleteAccReqSchema,
} from './schemas/delete-acc-req.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DeleteAccReq.name, schema: DeleteAccReqSchema },
    ]),
    forwardRef(() => UserModule),
  ],
  controllers: [DeleteAccReqController],
  providers: [DeleteAccReqService, DeleteAccReqRepository],
  exports: [DeleteAccReqService, DeleteAccReqRepository],
})
export class DeleteAccReqModule {}
