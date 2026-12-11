import { Module, forwardRef } from '@nestjs/common';
import { UserModule } from '../user/user.module';
import { VivoxController } from './vivox.controller';
import { VivoxService } from './vivox.service';

/** `POST /vivox/token`: server-signed Vivox tokens (A27). Redis is global. */
@Module({
  imports: [forwardRef(() => UserModule)],
  controllers: [VivoxController],
  providers: [VivoxService],
})
export class VivoxModule {}
