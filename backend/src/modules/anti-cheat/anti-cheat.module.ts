import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '@/modules/user/user.module';
import { AntiCheatController } from './anti-cheat.controller';
import { AntiCheatService } from './anti-cheat.service';
import { AntiCheatFlagRepository } from './repositories/anti-cheat-flag.repository';
import {
  AntiCheatFlag,
  AntiCheatFlagSchema,
} from './schemas/anti-cheat-flag.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AntiCheatFlag.name, schema: AntiCheatFlagSchema },
    ]),
    forwardRef(() => UserModule),
  ],
  controllers: [AntiCheatController],
  providers: [AntiCheatService, AntiCheatFlagRepository],
})
export class AntiCheatModule {}
