import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { AssetDataService } from '../assetData/assetData.service';
import { catalogItem } from '../catalog/catalog.data';
import { ClockService } from '../clock/clock.service';
import {
  LEVEL_CONSUMABLE_CATEGORIES,
  type LevelRewardRow,
} from '../config/keys/level-rewards.schema';
import { InboxService } from '../inbox/inbox.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { LevelRewardService } from './level-reward.service';
import type { RewardGrantRow } from './repositories/reward-grant.repository';
import { RewardGrantService } from './reward-grant.service';
import { deliverableCodes } from './reward-item.rules';

/** Rows read at once. */
export const HAND_OVER_BATCH = 200;
/** Captains served at the same time (one Captain's levels go one by one). */
export const HAND_OVER_PARALLEL = 10;
/** A run stops here; the next one (every 5 minutes) goes on. */
export const HAND_OVER_RUN_MS = 4 * 60_000;
/** A hand-over not finished after this time is taken up again. */
export const HAND_OVER_RETRY_MS = 10 * 60_000;

/**
 * BF71 · Level Rewards #14: a level whose item did not exist yet shows
 * "Coming soon". Once ADM-49 sets the level's item and the catalog has it,
 * every Captain who already reached the level gets it: once, with an Inbox
 * message (NT-042), and no second RC.
 */
@Injectable()
export class LevelItemHandOverService {
  private readonly logger = new Logger(LevelItemHandOverService.name);
  private running = false;

  constructor(
    private readonly levels: LevelRewardService,
    private readonly grants: RewardGrantService,
    private readonly assetData: AssetDataService,
    @Inject(forwardRef(() => InboxService))
    private readonly inbox: InboxService,
    private readonly clock: ClockService,
  ) {}

  /** Levels whose item can be given today. */
  async readyLevels(): Promise<Map<number, LevelRewardRow>> {
    const rows = (await this.levels.table()).filter(
      (row) => row.item_id && !row.placeholder,
    );
    const codes = rows.map((row) => row.item_id);
    const ready = deliverableCodes(
      codes,
      await this.assetData.findActiveByItemCodes(codes),
    );
    return new Map(
      rows.filter((r) => ready.has(r.item_id)).map((r) => [r.level, r]),
    );
  }

  /** One run. Returns the items handed over. */
  async run(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const deadline = Date.now() + HAND_OVER_RUN_MS;
      const table = new Map(
        (await this.levels.table()).map((row) => [row.level, row]),
      );
      let given = 0;

      // Started earlier and not finished, e.g. the server stopped in between.
      const stale = await this.grants.unfinishedHandOvers(
        new Date(this.clock.now().getTime() - HAND_OVER_RETRY_MS),
        HAND_OVER_BATCH,
      );
      given += await this.handOverAll(stale, table, deadline);

      const ready = await this.readyLevels();
      while (ready.size && Date.now() < deadline) {
        const rows = await this.grants.findWaitingLevels(
          [...ready.keys()],
          HAND_OVER_BATCH,
        );
        if (!rows.length) break;
        const done = await this.handOverAll(rows, ready, deadline);
        given += done;
        // Nothing moved (the database refuses, an item just left the
        // catalog): the next run tries again.
        if (!done) break;
      }
      return given;
    } finally {
      this.running = false;
    }
  }

  private async handOverAll(
    rows: readonly RewardGrantRow[],
    table: ReadonlyMap<number, LevelRewardRow>,
    deadline: number,
  ): Promise<number> {
    const byUser = new Map<string, RewardGrantRow[]>();
    for (const row of rows) {
      const key = String(row.userId);
      byUser.set(key, [...(byUser.get(key) ?? []), row]);
    }
    const queue = [...byUser.values()];
    let given = 0;
    const worker = async () => {
      for (let own = queue.shift(); own; own = queue.shift()) {
        own.sort((a, b) => levelOf(a) - levelOf(b));
        for (const row of own) {
          if (Date.now() >= deadline) return;
          if (await this.handOverOne(row, table)) given += 1;
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(HAND_OVER_PARALLEL, queue.length) },
        worker,
      ),
    );
    return given;
  }

  private async handOverOne(
    waiting: RewardGrantRow,
    table: ReadonlyMap<number, LevelRewardRow>,
  ): Promise<boolean> {
    const level = levelOf(waiting);
    const reward = table.get(level);
    if (!reward) return false;
    const at = this.clock.now();
    try {
      const row = await this.grants.handOver(waiting, reward.item_id, {
        consumable: LEVEL_CONSUMABLE_CATEGORIES.has(reward.category),
        at,
      });
      if (!row) return false;
      const code = row.item!.itemCode;
      // Also when the Captain already had the item: it is in the Garage. The
      // message is written once per grant row, however often this runs.
      await this.inbox.write({
        userId: String(row.userId),
        type: InboxMessageType.LEVEL_REWARD,
        sourceRef: `level_reward:${String(row._id)}`,
        vars: {
          level,
          item_name: catalogItem(code)?.name ?? code,
          item_code: code,
        },
      });
      await this.grants.finishHandOver(row._id);
      return true;
    } catch (error) {
      this.logger.error(
        `LEVEL_ITEM_HAND_OVER_FAILED key=${waiting.grantKey} item=${reward.item_id}: ${String(error)}`,
      );
      await this.grants
        .postponeHandOver(waiting._id, at)
        .catch(() => undefined);
      return false;
    }
  }
}

function levelOf(row: RewardGrantRow): number {
  return Number(row.meta?.level ?? 0);
}
