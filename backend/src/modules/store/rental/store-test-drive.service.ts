import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE, type CatalogItem } from '../../catalog/catalog.data';
import { ServerAnalyticsService } from '../../analytics/server-analytics.service';
import { ClockService } from '../../clock/clock.service';
import { PlayerInventoryService } from '../../player-inventory/player-inventory.service';
import { PlaySessionService } from '../../play-session/play-session.service';
import { UserService } from '../../user/user.service';
import {
  StoreFrontRepository,
  type StoreTestDriveRow,
} from '../repositories/store-front.repository';
import { StoreRentalStatus } from '../schemas/store-front.schema';
import { StoreContextService } from '../front/store-context.service';
import { saleBlock, storeItem } from '../front/store-items';
import { StoreGrantService } from '../purchase/store-grant.service';
import { canTestDrive, clampDriven } from './rental-rules';
import { TEST_DRIVE_SOURCE, TimedCarService } from './timed-car.service';

/** A drive whose client sent nothing for this long is closed (app closed). */
export const TEST_DRIVE_QUIET_S = 120;
/** NT-014 card cap on the Store pedestal (Notifications NT-014: 14 d). */
const CARD_CAP_MS = 14 * 86_400_000;
/** NT-014 eligibility (Notifications › Triggers): Match-10+ players. */
export const NT014_MIN_MATCHES = 10;

export interface TestDriveState {
  budgetS: number;
  usedS: number;
  remainingS: number;
}

/**
 * G07 · Test Drive (STO-06; Car Trial #1–#3 as changed by Ashish 2026-10-22,
 * Module_Plan O1): a free per-car time budget (admin `store.rentals.
 * test_drive_minutes`, default 10) that counts only while driving and can be
 * split over several drives; the Store shows what is left. A drive opens
 * Training with that car: the car is a timed instance (source `test_drive`)
 * and the driven car for the drive; at the end it leaves and the Captain's
 * own car comes back. No rewards (#1): the client opens no Training ticket.
 *
 * The client reports driven seconds; each report is clamped to the
 * wall-clock time since the last one and to what is left (server-authoritative
 * budget). A drive with no report for 2 min is closed.
 */
@Injectable()
export class StoreTestDriveService {
  private readonly logger = new Logger(StoreTestDriveService.name);

  constructor(
    private readonly repo: StoreFrontRepository,
    private readonly store: StoreContextService,
    private readonly grants: StoreGrantService,
    private readonly timed: TimedCarService,
    private readonly inventory: PlayerInventoryService,
    private readonly clock: ClockService,
    private readonly analytics: ServerAnalyticsService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => PlaySessionService))
    private readonly sessions: PlaySessionService,
  ) {}

  /** BF53 · NT-014 eligibility facts: completed matches and the open session's start. */
  private async cardFacts(
    userId: string,
  ): Promise<{ completedMatches: number; sessionStartedAt: Date | null }> {
    const [user, sessionStartedAt] = await Promise.all([
      this.users.findLeanById(userId, { completedMatches: 1 }),
      this.sessions.currentStartedAt(userId),
    ]);
    const n = Number(user?.completedMatches ?? 0);
    return {
      completedMatches: Number.isFinite(n) ? n : 0,
      sessionStartedAt,
    };
  }

  private async budgetS(): Promise<number> {
    return (await this.store.rentals()).test_drive_minutes * 60;
  }

  static state(row: StoreTestDriveRow | null, budgetS: number): TestDriveState {
    const usedS = Math.min(budgetS, row?.usedS ?? 0);
    return { budgetS, usedS, remainingS: Math.max(0, budgetS - usedS) };
  }

  /** The Store's view of one car (STO-05 Test drive row). */
  async stateOf(userId: string, carCode: string): Promise<TestDriveState> {
    const [row, budget] = await Promise.all([
      this.repo.testDriveOf(userId, carCode),
      this.budgetS(),
    ]);
    return StoreTestDriveService.state(row, budget);
  }

  /**
   * NT-014 (in-app card on the Store pedestal car, next to Buy / Rent; Ashish
   * 2026-10-22): the pedestal cars not test-driven yet whose card was not
   * shown in the last 14 days. The 'Engaged' audience (SG-02) is not stored
   * yet (M07), so it is not applied.
   *
   * BF53 · QA TC-123 (Notifications NT-014: trigger 'store_view pedestal & no
   * test_drive', timing 'Next session', eligibility 'Match-10+ players'):
   * reading the showroom is the pedestal view; a car seen in this session gets
   * its card in a later session, and only for a Captain with 10+ completed
   * matches. A brand-new Captain never gets it on the first Store visit.
   */
  async cardCars(userId: string, codes: readonly string[]): Promise<string[]> {
    const at = this.clock.now();
    const now = at.getTime();
    const [list, facts] = await Promise.all([
      this.repo.testDrivesOf(userId),
      this.cardFacts(userId),
    ]);
    const rows = new Map(list.map((r) => [r.carCode, r]));
    const unseen = codes.filter((c) => !rows.get(c)?.seenAt);
    if (unseen.length) await this.repo.markTestDriveSeen(userId, unseen, at);
    if (facts.completedMatches < NT014_MIN_MATCHES) return [];
    const sessionStart = (facts.sessionStartedAt ?? at).getTime();
    return codes.filter((c) => {
      const r = rows.get(c);
      if (!r?.seenAt || new Date(r.seenAt).getTime() >= sessionStart) {
        return false;
      }
      if ((r.usedS ?? 0) > 0 || (r.drives ?? 0) > 0) return false;
      return !r.cardAt || now - new Date(r.cardAt).getTime() >= CARD_CAP_MS;
    });
  }

  /** POST /store/test-drives/:carCode/card — the NT-014 card was shown. */
  async cardShown(userId: string, carCode: string): Promise<{ ok: boolean }> {
    if (!storeItem(carCode)) {
      throw new NotFoundException({
        code: 'ITEM_NOT_FOUND',
        message: `${carCode} is not in the store`,
      });
    }
    await this.repo.markTestDriveCard(userId, carCode, this.clock.now());
    return { ok: true };
  }

  /** POST /store/test-drives — open a drive (Training with that car). */
  async start(userId: string, carCode: string) {
    const item = storeItem(carCode);
    if (!item || item.type !== AssetType.CAR_SKIN) {
      throw new ForbiddenException({
        code: 'NOT_TEST_DRIVABLE',
        message: `${carCode} is not a store car`,
      });
    }
    const ctx = await this.store.context();
    const block = saleBlock(
      item.code,
      ctx.rel,
      ctx.now,
      new Set(ctx.resting.keys()),
      ctx.redropCodes,
    );
    if (!canTestDrive(item, block)) {
      throw new ForbiddenException({
        code: 'NOT_TEST_DRIVABLE',
        message: `${carCode} can't be test-driven now`,
      });
    }
    if (await this.grants.owns(userId, item.code)) {
      throw new ConflictException({
        code: 'ALREADY_OWNED',
        message: `${item.code} is already owned`,
      });
    }
    const now = this.clock.now();
    const rented = (await this.repo.rentalsOf(userId)).some(
      (r) =>
        r.carCode === item.code &&
        r.status === StoreRentalStatus.ACTIVE &&
        r.endsAt &&
        new Date(r.endsAt).getTime() > now.getTime(),
    );
    if (rented) {
      throw new ConflictException({
        code: 'RENTED',
        message: 'This car is rented: drive it from the Garage',
      });
    }
    const budget = await this.budgetS();
    let row = await this.repo.testDriveOf(userId, item.code);
    if (row?.sessionId) {
      // a drive left open (app closed, a second tap): it ends first
      await this.close(row, budget);
      row = await this.repo.testDriveOf(userId, item.code);
    }
    const before = StoreTestDriveService.state(row, budget);
    if (before.remainingS <= 0) {
      throw new ConflictException({
        code: 'TEST_DRIVE_USED',
        message: 'The test drive time for this car is used up',
        ...before,
      });
    }

    const doc = (await this.inventory.ownedSnapshot(userId, null)) ?? {};
    const prevSkin = (doc.eqpGlobalSkin as number | null | undefined) ?? null;
    const prevCar = (doc.eqpCar as number | null | undefined) ?? null;
    const geometry = await this.timed.geometry(item);
    const inst = await this.timed.add(
      userId,
      item,
      TEST_DRIVE_SOURCE,
      now,
      geometry,
      null,
    );
    const sessionId = randomUUID();
    const opened = await this.repo.openTestDrive(userId, item.code, {
      sessionId,
      startedAt: now,
      rows: inst.rows,
      madeConfig: inst.madeConfig,
      prevSkin,
      prevCar,
    });
    if (!opened) {
      await this.timed.remove(userId, item, TEST_DRIVE_SOURCE, inst, {
        skin: prevSkin,
      });
      throw new ConflictException({
        code: 'TEST_DRIVE_OPEN',
        message: 'A test drive of this car is already running',
      });
    }
    await this.timed.afterAdd(userId);
    await this.timed.drive(userId, item);
    if ((opened.drives ?? 0) <= 1) {
      // Surfacing #8: test drives are an interest signal (first drive per Captain)
      await this.repo
        .incStat(item.code, 'testDrives', 1)
        .catch(() => undefined);
    }
    this.analytics.emit({
      name: 'test_drive',
      userId,
      params: {
        action: 'start',
        car_model: item.modelCode ?? '',
        car_theme: item.name,
        duration_s: 0,
        completed: false,
      },
    });
    return {
      data: {
        sessionId,
        carCode: item.code,
        carSkinAssetId: item.assetId,
        carModelAssetId: TimedCarService.modelOf(item).assetId,
        ...before,
        serverTime: now.toISOString(),
      },
    };
  }

  /**
   * POST /store/test-drives/:sessionId/beat — `drivenS` = seconds driven
   * since the last report. Ends the drive when the budget runs out.
   */
  async beat(userId: string, sessionId: string, drivenS: number) {
    const row = await this.open(userId, sessionId);
    const budget = await this.budgetS();
    const out = await this.add(row, drivenS, budget);
    const state = StoreTestDriveService.state(out, budget);
    if (state.remainingS <= 0) await this.close(out, budget);
    return { data: { ...state, ended: state.remainingS <= 0 } };
  }

  /** POST /store/test-drives/:sessionId/end — the drive ends (quit or time up). */
  async end(userId: string, sessionId: string, drivenS: number) {
    const budget = await this.budgetS();
    const row = await this.repo.testDriveBySession(userId, sessionId);
    if (!row) {
      // already closed (time up on a beat, the sweep): the state as it is
      const last = await this.repo.testDriveByLastSession(userId, sessionId);
      if (!last) {
        throw new NotFoundException({
          code: 'TEST_DRIVE_NOT_FOUND',
          message: 'Test drive not found',
        });
      }
      return {
        data: { ...StoreTestDriveService.state(last, budget), ended: true },
      };
    }
    const out = await this.add(row, drivenS, budget);
    await this.close(out, budget);
    return {
      data: { ...StoreTestDriveService.state(out, budget), ended: true },
    };
  }

  /** Closes the drives whose client went quiet (TEST_DRIVE_QUIET_S). */
  async closeStale(): Promise<number> {
    const before = new Date(
      this.clock.now().getTime() - TEST_DRIVE_QUIET_S * 1000,
    );
    const rows = await this.repo.staleTestDrives(before);
    if (!rows.length) return 0;
    const budget = await this.budgetS();
    let n = 0;
    for (const row of rows) {
      try {
        if (await this.close(row, budget)) n++;
      } catch (e) {
        this.logger.error(`test drive ${String(row._id)}: ${String(e)}`);
      }
    }
    return n;
  }

  private async open(
    userId: string,
    sessionId: string,
  ): Promise<StoreTestDriveRow> {
    const row = await this.repo.testDriveBySession(userId, sessionId);
    if (!row) {
      throw new NotFoundException({
        code: 'TEST_DRIVE_ENDED',
        message: 'This test drive has ended',
      });
    }
    return row;
  }

  private async add(
    row: StoreTestDriveRow,
    drivenS: number,
    budget: number,
  ): Promise<StoreTestDriveRow> {
    const now = this.clock.now();
    const since =
      (now.getTime() - new Date(row.beatAt ?? row.startedAt ?? now).getTime()) /
      1000;
    const left = Math.max(0, budget - (row.usedS ?? 0));
    const add = clampDriven(drivenS, since, left);
    const out = await this.repo.beatTestDrive(
      row._id,
      row.sessionId!,
      add,
      now,
    );
    return out ?? row;
  }

  /** Ends a drive once: the car leaves, the Captain's own car is back. */
  private async close(
    row: StoreTestDriveRow,
    budget: number,
  ): Promise<boolean> {
    const closed = await this.repo.closeTestDrive(row._id, row.sessionId!);
    if (!closed) return false;
    const userId = String(closed.userId);
    const item: CatalogItem | undefined = CATALOG_BY_CODE.get(closed.carCode);
    if (item) {
      await this.timed.remove(
        userId,
        item,
        TEST_DRIVE_SOURCE,
        { rows: closed.rows ?? [], madeConfig: Boolean(closed.madeConfig) },
        { skin: closed.prevSkin ?? null },
      );
    }
    const used = closed.usedS ?? 0;
    this.analytics.emit({
      name: 'test_drive',
      userId,
      params: {
        action: 'end',
        car_model: item?.modelCode ?? '',
        car_theme: item?.name ?? closed.carCode,
        duration_s: closed.sessionS ?? 0,
        completed: used >= budget,
      },
    });
    return true;
  }
}
