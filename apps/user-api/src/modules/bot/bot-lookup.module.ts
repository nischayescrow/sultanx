import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BotLookupService } from './bot-lookup.service';
import { BotAccountRepository } from './repositories/bot-account.repository';
import { BotAccount, BotAccountSchema } from './schemas/bot-account.schema';

/**
 * The light half of BotModule: the bot-account lookup only (mongoose + the
 * bot_accounts schema), safe to import from modules in the User cycle (BF37).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BotAccount.name, schema: BotAccountSchema },
    ]),
  ],
  providers: [BotLookupService, BotAccountRepository],
  exports: [BotLookupService],
})
export class BotLookupModule {}
