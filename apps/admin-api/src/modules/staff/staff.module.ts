import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { RedisModule } from '@/modules/redis/redis.module';
import { UserAuthProviderModule } from '@/modules/user-auth-provider/user-auth-provider.module';
import { UserModule } from '@/modules/user/user.module';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

/** ADM-47 Staff & roles. */
@Module({
  imports: [AuthModule, UserModule, UserAuthProviderModule, RedisModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
