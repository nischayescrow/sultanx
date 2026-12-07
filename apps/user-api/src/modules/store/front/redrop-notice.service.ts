import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import { NotifTriggerService } from '../../notif/notif-trigger.service';
import { StoreContextService } from './store-context.service';

/**
 * BF18 · NT-013 'Your vote won' (Store Design #12–13, Surfacing #26;
 * Notifications NT-013, Copy 2026-11-26): once a planned Re-Drop is in its
 * own week, every Captain who voted for one of its returning items gets one
 * Inbox message + push per item ("{item_name} is back in the Store this
 * Thursday."). Idempotent: the Inbox / push keys are per Captain, Re-Drop
 * and item, and the Re-Drop is marked once everyone was sent.
 */
@Injectable()
export class RedropNoticeService {
  private readonly logger = new Logger(RedropNoticeService.name);

  constructor(
    private readonly store: StoreContextService,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
  ) {}

  /** Minute sweep: returns how many notices went out. */
  async sweep(): Promise<number> {
    const due = await this.store.redropNoticesDue();
    let total = 0;
    for (const d of due) {
      const sent: Record<string, number> = {};
      for (const it of d.items) {
        const name = CATALOG_BY_CODE.get(it.code)?.name ?? it.code;
        for (const userId of it.voters) {
          await this.notif.redropVoteWon({
            userId,
            redropId: d.redrop.id,
            itemCode: it.code,
            itemName: name,
            opensAt: new Date(d.redrop.at),
          });
        }
        sent[it.code] = it.voters.length;
        total += it.voters.length;
      }
      await this.store.markRedropNoticed(d.redrop, sent);
      this.logger.log(
        `NT-013 Re-Drop ${d.redrop.id}: ${
          Object.entries(sent)
            .map(([c, n]) => `${c} ${n}`)
            .join(', ') || 'no returning items'
        }`,
      );
    }
    return total;
  }
}
