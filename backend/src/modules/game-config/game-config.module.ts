import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { UserModule } from '@/modules/user/user.module';
import { GameConfigController } from './game-config.controller';
import { GameConfigService } from './game-config.service';

/** Remote config editor on DriftGame's config admin API (T35). */
@Module({
  imports: [forwardRef(() => UserModule), AuthModule],
  controllers: [GameConfigController],
  providers: [GameConfigService],
  exports: [GameConfigService],
})
export class GameConfigModule {}
