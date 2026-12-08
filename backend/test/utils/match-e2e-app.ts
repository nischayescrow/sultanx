/**
 * Lean HTTP app for the match authority e2e specs (P1 T13–T15): the real
 * match / telemetry controllers, guards, services and repositories on the
 * development Mongo, behind a header auth stub (`x-test-user` = user id).
 * Remote config, mode gate, play sessions, roster lookups and BullMQ are
 * stubbed, so no Redis connection is opened.
 */
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Provider,
  Type,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { ClockService } from '../../src/modules/clock/clock.service';
import { LOBBY_DEFAULTS } from '../../src/modules/config/keys/lobby.schema';
import { ModeGateService } from '../../src/modules/config/mode-gate.service';
import { PlaySessionService } from '../../src/modules/play-session/play-session.service';
import { MatchController } from '../../src/modules/match/match.controller';
import { MatchService } from '../../src/modules/match/match.service';
import { MatchTicketGuard } from '../../src/modules/match/match-ticket.guard';
import { TicketService } from '../../src/modules/match/ticket.service';
import { MatchConfigService } from '../../src/modules/match/match-config.service';
import { MatchRosterService } from '../../src/modules/match/match-roster.service';
import { MatchDeadlineScheduler } from '../../src/modules/match/match-deadline.scheduler';
import { MatchRepository } from '../../src/modules/match/repositories/match.repository';
import { BotService } from '../../src/modules/bot/bot.service';
import { botPlatesForMatch } from '../../src/modules/bot/bot-plate';
import {
  Match,
  MatchDocument,
  MatchSchema,
} from '../../src/modules/match/schemas/match.schema';
import type {
  PinnedMatchConfig,
  RankRef,
} from '../../src/modules/match/types/match.types';

export const E2E_TICKET_SECRET = 'e2e-match-ticket-secret-0123456789abcdef';

export const PINNED: PinnedMatchConfig = {
  snapshot_id: 'cfg_e2e',
  scoring_v: 1,
  rewards_v: 0,
  rank_v: 0,
  physics_v: 1,
};

@Injectable()
class HeaderAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; user?: string }>();
    const user = req.headers['x-test-user'];
    if (!user) throw new UnauthorizedException();
    req.user = user;
    return true;
  }
}

export type MatchE2eApp = {
  app: NestFastifyApplication;
  conn: Connection;
  matches: Model<MatchDocument>;
  clock: { value: Date };
  service: MatchService;
  users: Types.ObjectId[];
  newUser: () => string;
  close: () => Promise<void>;
};

export async function createMatchE2eApp(
  extra: {
    controllers?: Type<unknown>[];
    providers?: Provider[];
    models?: { name: string; schema: mongoose.Schema }[];
  } = {},
): Promise<MatchE2eApp> {
  const conn = await mongoose
    .createConnection(process.env.MONGODB_URI!)
    .asPromise();
  const matches = conn.model<MatchDocument>(Match.name, MatchSchema);
  await matches.createIndexes();
  const models = (extra.models ?? []).map(({ name, schema }) => {
    const model = conn.model(name, schema);
    return { provide: getModelToken(name), useValue: model, model };
  });
  await Promise.all(models.map((m) => m.model.createIndexes()));

  const clock = { value: new Date() };
  const clockService = new ClockService();
  jest.spyOn(clockService, 'now').mockImplementation(() => clock.value);

  const tickets = new TicketService({
    get: (key: string) =>
      key === 'MATCH_TICKET_SECRET' ? E2E_TICKET_SECRET : undefined,
    getOrThrow: () => {
      throw new Error('not used');
    },
  } as never);
  const salik: RankRef = { rank: 'salik', sub_tier: null };
  const roster = {
    human: async (userId: string, slot: number) => ({
      slot,
      player_id: `SX-${userId.slice(-5)}`,
      display_name: `Captain ${userId.slice(-4)}`,
      rank: salik,
    }),
    ai: (slot: number, rank: RankRef) => ({
      slot,
      player_id: '',
      display_name: '',
      rank,
      ai: { seed: 7, profile: 'default' },
    }),
    // the real bot row (name, player id, the human's rank, the bot's plate)
    bot: (bot: Parameters<MatchRosterService['bot']>[0], rank: RankRef) =>
      MatchRosterService.prototype.bot.call(null, bot, rank),
  };
  // Bot leases (T16) without the account pool: a fixed id per slot, a real
  // random plate per bot (Number Plate Economy #30).
  const bots = {
    leaseForMatch: async (_m: unknown, slots: number[], profile: string) => {
      const plates = botPlatesForMatch(slots.length);
      return slots.map((slot, i) => ({
        slot,
        userId: new Types.ObjectId().toString(),
        playerId: `BOT${slot}`,
        displayName: `Player#000000${slot}`,
        seed: 7,
        profile,
        plate: plates[i],
      }));
    },
    release: async () => undefined,
    releaseForMatch: async () => undefined,
  };

  const moduleRef = await Test.createTestingModule({
    controllers: [MatchController, ...(extra.controllers ?? [])],
    providers: [
      MatchService,
      MatchTicketGuard,
      MatchRepository,
      { provide: getModelToken(Match.name), useValue: matches },
      ...models.map(({ provide, useValue }) => ({ provide, useValue })),
      { provide: TicketService, useValue: tickets },
      { provide: ClockService, useValue: clockService },
      {
        provide: MatchConfigService,
        useValue: {
          pin: async () => ({ pinned: PINNED, lobby: LOBBY_DEFAULTS }),
        },
      },
      {
        provide: ModeGateService,
        useValue: { assertCanStart: async () => undefined },
      },
      {
        provide: PlaySessionService,
        useValue: {
          touch: async () => true,
          forTicket: async (_userId: string, id: string) => ({
            id,
            renewed: false,
          }),
        },
      },
      { provide: MatchRosterService, useValue: roster },
      { provide: BotService, useValue: bots },
      {
        provide: MatchDeadlineScheduler,
        useValue: { setHandler: () => undefined, schedule: async () => {} },
      },
      { provide: APP_GUARD, useClass: HeaderAuthGuard },
      ...(extra.providers ?? []),
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      stopAtFirstError: true,
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const users: Types.ObjectId[] = [];
  return {
    app,
    conn,
    matches,
    clock,
    service: app.get(MatchService),
    users,
    newUser: () => {
      const id = new Types.ObjectId();
      users.push(id);
      return id.toString();
    },
    close: async () => {
      const ids = await matches.distinct('_id', {
        'participants.userId': { $in: users },
      });
      for (const { model } of models) {
        await model.deleteMany({ matchId: { $in: ids } });
      }
      await matches.deleteMany({ 'participants.userId': { $in: users } });
      await app.close();
      await conn.close();
    },
  };
}

let fusionSeq = 0;
export const newFusionSession = () =>
  `fs-e2e-${Date.now().toString(36)}-${++fusionSeq}`;

let requestSeq = 0;
/** Unique v4-shaped UUID per call. */
export function newRequestId(): string {
  const n = (Date.now() * 1000 + ++requestSeq).toString(16).padStart(12, '0');
  return `7f1c2c5e-3c1a-4b7e-9a4f-${n.slice(-12)}`;
}

export const PLAY_SESSION_ID = '01JAB3P0000000000000000000';

export type E2eTicket = {
  ticket: string;
  telemetry_key: string;
  claims: Record<string, any>;
};

/** HTTP helpers bound to one app: `x-test-user` auth + optional match ticket. */
export function matchClient(h: MatchE2eApp) {
  async function call(
    method: 'GET' | 'POST',
    url: string,
    user: string,
    payload?: object | string | Buffer,
    ticket?: string,
    headers: Record<string, string> = {},
  ) {
    const res = await h.app.inject({
      method,
      url,
      payload,
      headers: {
        'x-test-user': user,
        ...(ticket ? { 'x-match-ticket': ticket } : {}),
        ...headers,
      },
    });
    return { status: res.statusCode, body: res.json() };
  }

  const ticketBody = (over: Record<string, unknown> = {}) => ({
    request_id: newRequestId(),
    mode: 'drift_duel',
    room_kind: 'auto',
    fusion_session: newFusionSession(),
    play_session_id: PLAY_SESSION_ID,
    client_build: 120,
    ...over,
  });

  async function ticket(
    user: string,
    over: Record<string, unknown> = {},
  ): Promise<E2eTicket> {
    const res = await call('POST', '/matches/tickets', user, ticketBody(over));
    if (res.status !== 200) {
      throw new Error(`ticket ${res.status}: ${JSON.stringify(res.body)}`);
    }
    return res.body.data;
  }

  const start = (user: string, t: E2eTicket, aiFill = 0) =>
    call(
      'POST',
      `/matches/${t.claims.match_id}/start`,
      user,
      { ai_fill: aiFill },
      t.ticket,
    );

  const finish = (
    user: string,
    t: E2eTicket,
    exit: 'finished' | 'quit',
    summary: Partial<Record<string, number>> = {},
    lastSeq = -1,
  ) =>
    call(
      'POST',
      `/matches/${t.claims.match_id}/finish`,
      user,
      {
        exit,
        last_seq: lastSeq,
        client_summary: {
          drift_points: 0,
          longest_drift_ms: 0,
          peak_drift_speed_dkmh: 0,
          best_single_drift: 0,
          ...summary,
        },
      },
      t.ticket,
    );

  const telemetry = (
    user: string,
    t: E2eTicket,
    batch: object | string | Buffer,
    headers: Record<string, string> = {},
  ) =>
    call(
      'POST',
      `/matches/${t.claims.match_id}/telemetry`,
      user,
      batch,
      t.ticket,
      { 'content-type': 'application/json', ...headers },
    );

  return { call, ticketBody, ticket, start, finish, telemetry };
}
