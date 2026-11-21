/**
 * M21 · the one dev-only Earned Edition test entry (Maulik §38 item 1),
 * written through the live-ops config (`earned_editions`), not a migration:
 * draft → approve → activate on `RemoteConfigService`, so the version, its
 * approval and the audit rows are the same as an admin edit, and
 * `config:changed` tells running servers.
 *
 *   TRL-005 Ember Trace (Drift Trail, CNT-17a, Epic) at 7,500 RC
 *
 * The GDD roster (SX-093) is Ashish's; this row only lets STO-28 be tested.
 * Light path: one Mongo + one Redis, no AppModule. Never in production.
 * On a store clock before the launch drop (07 Jan 2027) the item is not
 * released yet, so STO-28 shows it only with STORE_TIME_OFFSET_DAYS.
 *
 * Dry run (read only): npx ts-node -r tsconfig-paths/register scripts/m21-earned-edition-dev-entry.ts
 * Write:               add --yes
 * Take it back:        add --clear --yes (activates an empty roster)
 * Run inside backend/ with the dev .env loaded (node --env-file=.env …).
 */
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { MongooseModule, getConnectionToken } from '@nestjs/mongoose';
import Redis from 'ioredis';
import type { Connection } from 'mongoose';
import { isDeepStrictEqual } from 'node:util';
import { AdminAuditModule } from '@/modules/admin-audit/admin-audit.module';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  earnedEditionPriceChange,
  type EarnedEditionsConfig,
} from '@/modules/config/keys/earned-editions.schema';
import { ConfigEntryRepository } from '@/modules/config/repositories/config-entry.repository';
import { ConfigSnapshotRepository } from '@/modules/config/repositories/config-snapshot.repository';
import {
  ConfigEntry,
  ConfigEntrySchema,
} from '@/modules/config/schemas/config-entry.schema';
import {
  ConfigSnapshot,
  ConfigSnapshotSchema,
} from '@/modules/config/schemas/config-snapshot.schema';
import { REDIS_CLIENT } from '@/modules/redis/redis.constant';
import { RedisService } from '@/modules/redis/redis.service';
import { SocketService } from '@/modules/socket/socket.service';

const KEY = 'earned_editions';
const ENTRY: EarnedEditionsConfig = {
  items: [{ item: 'TRL-005', price_rc: 7500 }],
};
const REASON =
  "M21 dev-only Earned Edition test entry (Maulik §38 item 1, Kanak's yes); roster SX-093 is Ashish's";
const CLEAR_REASON = 'M21 dev-only Earned Edition test entry taken back';

@Module({
  imports: [
    MongooseModule.forRoot(process.env.MONGODB_URI!),
    MongooseModule.forFeature([
      { name: ConfigEntry.name, schema: ConfigEntrySchema },
      { name: ConfigSnapshot.name, schema: ConfigSnapshotSchema },
    ]),
    AdminAuditModule,
  ],
  providers: [
    RemoteConfigService,
    ConfigEntryRepository,
    ConfigSnapshotRepository,
    ClockService,
    RedisService,
    // RedisService only needs the socket for presence; never used here.
    { provide: SocketService, useValue: {} },
    {
      provide: REDIS_CLIENT,
      useFactory: () =>
        new Redis({
          host: process.env.REDIS_HOST!,
          port: parseInt(process.env.REDIS_PORT!),
          username: process.env.REDIS_USERNAME,
          password: process.env.REDIS_PASSWORD,
          keyPrefix: 'driftgame:',
        }),
    },
  ],
})
class EarnedEditionEntryModule {}

/** Dry run: Mongo only (RemoteConfigService would seed missing keys on init). */
@Module({ imports: [MongooseModule.forRoot(process.env.MONGODB_URI!)] })
class ReadOnlyModule {}

async function dryRun(next: EarnedEditionsConfig): Promise<void> {
  const app = await NestFactory.createApplicationContext(ReadOnlyModule, {
    logger: ['error', 'warn'],
  });
  try {
    const row = await app
      .get<Connection>(getConnectionToken())
      .collection('config_entries')
      .findOne(
        { key: KEY, status: 'active' },
        { projection: { version: 1, payload: 1 } },
      );
    const current = (row?.payload ?? { items: [] }) as EarnedEditionsConfig;
    console.log(
      row
        ? `${KEY} active v${String(row.version)}: ${JSON.stringify(current)}`
        : `${KEY}: no entry yet (the write seeds v1 = empty default first)`,
    );
    console.log(`next: ${JSON.stringify(next)}`);
    console.log(
      isDeepStrictEqual(current, next)
        ? 'nothing to do: already active'
        : `approval: ${earnedEditionPriceChange(next, current) ?? 'none'}`,
    );
    console.log('dry run: nothing written (add --yes to write)');
  } finally {
    await app.close();
  }
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('dev only: refused with NODE_ENV=production');
  }
  const write = process.argv.includes('--yes');
  const clear = process.argv.includes('--clear');
  const next: EarnedEditionsConfig = clear ? { items: [] } : ENTRY;
  const reason = clear ? CLEAR_REASON : REASON;
  if (!write) return dryRun(next);

  const app = await NestFactory.createApplicationContext(
    EarnedEditionEntryModule,
    { logger: ['error', 'warn'] },
  );
  try {
    const config = app.get(RemoteConfigService);
    const current = await config.getActive(KEY, { fresh: true });
    console.log(
      `${KEY} active v${current.version}: ${JSON.stringify(current.payload)}`,
    );
    if (isDeepStrictEqual(current.payload, next)) {
      console.log('nothing to do: already active');
      return;
    }
    const actor = { actorId: null, reason };
    const draft = await config.createDraft(KEY, next, actor);
    await config.approve(KEY, draft.version, actor);
    const live = await config.activate(KEY, draft.version, actor);
    console.log(
      `activated ${KEY} v${live.version}: ${JSON.stringify(live.payload)}`,
    );
  } finally {
    await app.close();
    await app
      .get<Redis>(REDIS_CLIENT)
      .quit()
      .catch(() => undefined);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    new Logger('m21-earned-edition-dev-entry').error(
      String((error as Error)?.message ?? error).replace(
        /mongodb(\+srv)?:\/\/\S+/g,
        '<uri>',
      ),
    );
    process.exit(1);
  });
