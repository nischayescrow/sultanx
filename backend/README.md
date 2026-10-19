# DriftGame user API (Sultan X: Royal Drift)

NestJS 11 + Fastify, MongoDB (Mongoose), Redis, Socket.IO, BullMQ. Conventions and module map: `../CLAUDE.md`.

## Prerequisites

- Node 24 and npm
- MongoDB as a **replica set** (needed when `MONGO_TRANSACTIONS=true`) and Redis
- No Docker: install MongoDB and Redis natively, or point `.env` at the shared dev instances (database `driftgame`, never `driftgame_prod`)

## Setup

```bash
npm ci
cp .env.example .env   # fill in values; never commit .env
npm run migrate:up
npm run start:dev      # http://localhost:5000
```

For a local single-node replica set use `MONGODB_URI=mongodb://localhost:27017/driftgame?replicaSet=rs0&directConnection=true`.

## Tests

```bash
npm run lint           # eslint --fix
npm test               # unit specs (src/**/*.spec.ts), no DB needed
npm run test:e2e       # needs Mongo + Redis from .env
```

`test:e2e:live` (`prod-live-api.e2e-spec.ts`) targets a live host; skip it with `--testPathIgnorePatterns=prod-live-api`.

## Health

- `GET /health`: liveness, no dependencies checked
- `GET /health/ready`: 200 when Mongo and Redis are reachable, else 503

## Deploy

```bash
npm ci
npm run build
npm run migrate:up     # review pending migrations first (npm run migrate:status)
npm run start:prod     # node dist/main, e.g. under pm2
```

## HTTPS

TLS terminates at the reverse proxy or load balancer; Fastify runs with `trustProxy`. Set `HTTPS_ONLY=true` to answer 426 to any request whose `X-Forwarded-Proto` is not `https` (`/health*` stays open for probes).

## Feature flags (env)

| Var | Default | Meaning |
|---|---|---|
| `MONGO_TRANSACTIONS` | `false` | Wallet balance + ledger row commit in one Mongo transaction. Needs a replica set. |
| `GUEST_LEGACY_LOGIN` | `true` | Allows guest login with `auth_id` only (pre-P0 clients). Set `false` once the minimum app version sends `guest_secret`. |
| `HTTPS_ONLY` | `false` | See HTTPS above. |

## Dev/ops routes

Seed, reset and test routes (`*/seed`, `inventory/seedEquipe`, `leaderboard/reset`, `reward/progress/reset`, `level-progress/test`) are `@AdminOnly()`: they need an account with `role: 1` (ADMIN) and every call is written to the `AdminAudit` log.
