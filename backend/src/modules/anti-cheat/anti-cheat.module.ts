import { Module } from '@nestjs/common';
import { AntiCheatController } from './anti-cheat.controller';

/**
 * BF34a #12: anti-cheat review through DriftGame's `anti-cheat/admin`
 * routes (GameApiModule is global). The admin no longer reads
 * `anti_cheat_flags` from Mongo.
 */
@Module({
  controllers: [AntiCheatController],
})
export class AntiCheatModule {}
