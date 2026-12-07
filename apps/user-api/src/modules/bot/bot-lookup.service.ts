import { Injectable } from '@nestjs/common';
import { BotAccountRepository } from './repositories/bot-account.repository';

/**
 * "Which of these accounts are bots?" (bot_accounts rows), on its own so a
 * module inside the User import cycle can ask without loading BotModule's
 * driving / leaderboard graph (BF37: RecentPlayerService refuses bots).
 */
@Injectable()
export class BotLookupService {
  constructor(private readonly repo: BotAccountRepository) {}

  /** The bots among `userIds` (as id strings); invalid ids are skipped. */
  botUserIds(userIds: string[]): Promise<Set<string>> {
    return this.repo.botUserIds(userIds);
  }
}
