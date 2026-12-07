import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { UserModule } from '@/modules/user/user.module';
import { DesignChangeController } from './design-change.controller';
import { DesignChangeService } from './design-change.service';
import {
  DesignChangeRequest,
  DesignChangeRequestSchema,
} from './schemas/design-change-request.schema';

/** BF34b NEW-6: design-change requests to Ashish (ADM-45). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DesignChangeRequest.name, schema: DesignChangeRequestSchema },
    ]),
    ClockModule,
    forwardRef(() => UserModule),
  ],
  controllers: [DesignChangeController],
  providers: [DesignChangeService],
})
export class DesignChangeModule {}
