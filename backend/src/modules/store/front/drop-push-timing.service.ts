import { Inject, Injectable, OnModuleInit, forwardRef } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { AbService } from '../../config/ab.service';
import { countryCodeOf } from '../../config/ab-hooks';
import {
  type DropPushPlan,
  type DropPushTiming,
  type FeaturedWeek,
  NotifSchedulerService,
} from '../../notif/notif-scheduler.service';
import { storeItem } from './store-items';
import { StoreContextService } from './store-context.service';
import { armDrops, armHoursOf, dropNear } from './store-drop-arms';

/**
 * BF26 EX-011 · NT-010 (Maulik §89 #1): the Thursday drop push follows each
 * country's switchback arm. The EX-011 population is "all actives (drop push
 * + store)" (A/B Specs), so for a drop night where a country is on arm B the
 * store golive and NT-010 are both 21:00 GST; on arm A both are 20:00 GST.
 * The go-live comes from the same arm hours the Store uses (`armHoursOf` +
 * `armDrops`), so the push and the store open together. Quiet hours and the
 * 10:00–22:30 local send window still apply in the send path.
 */
@Injectable()
export class DropPushTimingService implements OnModuleInit, DropPushTiming {
  constructor(
    @InjectConnection() private readonly db: Connection,
    private readonly store: StoreContextService,
    private readonly ab: AbService,
    @Inject(forwardRef(() => NotifSchedulerService))
    private readonly scheduler: NotifSchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.setDropPushTiming(this);
  }

  async plan(around: Date): Promise<DropPushPlan | null> {
    const countries = await this.ab.countryDropCountries();
    if (countries.length === 0) return null;
    const live = await this.store.context();
    const drop = dropNear(live.cfg.drops, around);
    if (!drop) return null;
    const at = new Map<string, Date>();
    for (const country of countries) {
      const hours = armHoursOf(await this.ab.countryDropArms(country));
      at.set(country, new Date(armDrops([drop], hours)[0].at));
    }
    return { dropId: drop.id, liveAt: new Date(drop.at), countries: at };
  }

  /**
   * BF80: the earlier-car week of the drop near `around` (Store Design #9):
   * its kind and the car's name for NT-010 variant C / D, else null.
   */
  async featuredAround(around: Date): Promise<FeaturedWeek | null> {
    const live = await this.store.context();
    const drop = dropNear(live.cfg.drops, around);
    if (!drop?.featured) return null;
    const car = storeItem(drop.cars[0]);
    return car ? { kind: drop.featured, carName: car.name } : null;
  }

  /** The saved Play store country (`storeCountry`, BF16) of each Captain that has one. */
  async countriesOf(userIds: string[]): Promise<Map<string, string>> {
    const ids = userIds
      .filter((u) => Types.ObjectId.isValid(u))
      .map((u) => new Types.ObjectId(u));
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .collection('users')
      .find(
        { _id: { $in: ids }, storeCountry: { $type: 'string' } },
        { projection: { storeCountry: 1 } },
      )
      .toArray();
    const out = new Map<string, string>();
    for (const r of rows) {
      const cc = countryCodeOf((r as { storeCountry?: unknown }).storeCountry);
      if (cc) out.set(String(r._id), cc);
    }
    return out;
  }
}
