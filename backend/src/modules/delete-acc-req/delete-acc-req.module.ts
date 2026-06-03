import { forwardRef, Module } from '@nestjs/common';
import { DeleteAccReqService } from './delete-acc-req.service';
import { DeleteAccReqController } from './delete-acc-req.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DeleteAccReq,
  DeleteAccReqSchema,
} from './schema/delete-acc-req.schema';
import { DeleteAccReqRepository } from './repository/delete-acc-req.repository';
import { UserModule } from '../user/user.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DeleteAccReq.name, schema: DeleteAccReqSchema },
    ]),
    forwardRef(() => UserModule),
    TasksModule,
  ],
  controllers: [DeleteAccReqController],
  providers: [DeleteAccReqService, DeleteAccReqRepository],
  exports: [DeleteAccReqService],
})
export class DeleteAccReqModule {}
