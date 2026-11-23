import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { UserModule } from '../user/user.module';
import { QaTestAccountController } from './qa-test-account.controller';
import { QaTestAccountService } from './qa-test-account.service';

/** BF9 §39: QA test accounts + "grant all" (dev / staging only). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    // AdminGuard needs UserService.
    forwardRef(() => UserModule),
    forwardRef(() => PlayerInventoryModule),
  ],
  controllers: [QaTestAccountController],
  providers: [QaTestAccountService],
})
export class QaTestAccountModule {}
