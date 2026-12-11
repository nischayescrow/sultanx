import * as z from 'zod';
import { parseTrustProxy } from './trust-proxy';

const EnvSchema = z.object({
  PORT: z.string().min(1, 'Port is required!'),

  // Which box this is. Dev-only features (fake IAP validator, QA grants, fake
  // Google link, BP / live-event dev grants) check it. Optional and no default:
  // unset (as on the servers) keeps those features off (fail closed).
  NODE_ENV: z.enum(['development', 'staging', 'test', 'production']).optional(),

  // # MOngoDB
  MONGODB_URI: z.string().min(1, 'MongoDb URL is required!'),

  // #Redis
  REDIS_HOST: z.string().min(1, 'Redis host is required!'),
  REDIS_PORT: z.string().min(1, 'Redis port is required!'),
  REDIS_USERNAME: z.string().min(1, 'Redis user is required!'),
  REDIS_PASSWORD: z.string().min(1, 'Redis pasword is required!'),
  CACHE_TTL: z.string().min(1, 'Redis cache ttl is required!'),

  // # Google Local client
  GOOGLE_CLIENT_ID: z.string().min(1, 'Google client id is required!'),
  GOOGLE_CLIENT_SECRET: z.string().min(1, 'Google client secret is required!'),

  // # Token (JWT expiresIn strings, e.g. 24h / 7d)
  ACCESS_TOKEN_SECRET: z.string().min(1, 'Access token secret is required!'),
  ACCESS_TOKEN_EXPIRES_IN: z
    .string()
    .min(1, 'Access token expiry is required!'),
  REFRESH_TOKEN_SECRET: z.string().min(1, 'Refresh token secret is required!'),
  REFRESH_TOKEN_EXPIRES_IN: z
    .string()
    .min(1, 'Refresh token expiry is required!'),

  // #Firebase FCM
  FIREBASE_PROJECT_ID: z.string().min(1, 'Firebase project id is required!'),
  FIREBASE_CLIENT_EMAIL: z
    .string()
    .min(1, 'Firebase project client email is required!'),
  FIREBASE_PRIVATE_KEY: z
    .string()
    .min(1, 'Firebase project private key is required!'),
  // 'true' sends real pushes through firebase-admin with the 3 vars above
  // (M07); anything else uses the stub transport (logs only, sends nothing).
  FCM_SEND_ENABLED: z.enum(['true', 'false']).optional().default('false'),
  // 'off' stops the 15-minute push scheduler tick (campaigns, NT-008/031/033/034).
  NOTIF_SCHEDULER: z.enum(['on', 'off']).optional().default('on'),

  // #Guest login: 'true' lets pre-P0 clients sign in with auth_id only (no guest secret).
  // Set 'false' once the minimum app version sends guest_secret.
  GUEST_LEGACY_LOGIN: z.enum(['true', 'false']).optional().default('true'),

  // #Apple Sign In
  APPLE_CLIENT_ID: z.string().min(1, 'Apple client id is required!'),

  // #Player Level constants
  LEVEL_BASE_XP: z.string().min(1, 'Player Level base is required!'),
  LEVEL_MUTIPLIER: z.string().min(1, 'Player Level multiplier is required!'),

  //#Langauge
  DEFAULT_LANGUAGE: z.string().min(1, 'Default langauge is required!'),

  // #Presence / sockets
  PRESENCE_LEASE_TTL_MS: z.string().optional().default('60000'),
  PRESENCE_REFRESH_MS: z.string().optional().default('20000'),
  PRESENCE_GRACE_MS: z.string().optional().default('10000'),
  PRESENCE_REAPER_INTERVAL_MS: z.string().optional().default('2000'),
  // Optional browser Origins for HTTP + Socket.IO; empty = Unity-only.
  SOCKET_ALLOWED_ORIGINS: z.string().optional().default(''),

  // #Mongo multi-document transactions (wallet ledger). Needs a replica set.
  MONGO_TRANSACTIONS: z.enum(['true', 'false']).optional().default('false'),

  // #HTTPS: TLS terminates at the proxy/load balancer (needs TRUST_PROXY).
  // 'true' rejects requests whose X-Forwarded-Proto is not https (health probes exempt).
  HTTPS_ONLY: z.enum(['true', 'false']).optional().default('false'),
  // #Reverse proxy in front of the API (P0.2.7.3): 'false' (default, direct),
  // a hop count such as '1', or proxy IPs/CIDRs ('10.0.0.0/8,127.0.0.1').
  // Only trusted proxies may set X-Forwarded-For/-Proto; 'true' is rejected.
  TRUST_PROXY: z
    .string()
    .optional()
    .default('false')
    .superRefine((value, ctx) => {
      try {
        parseTrustProxy(value);
      } catch (err) {
        ctx.addIssue({ code: 'custom', message: (err as Error).message });
      }
    }),
  // #Max request body in bytes (Fastify bodyLimit). Default 1 MiB = Fastify's own.
  HTTP_BODY_LIMIT_BYTES: z
    .string()
    .optional()
    .default('1048576')
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 1024, {
      message: 'HTTP_BODY_LIMIT_BYTES must be a whole number >= 1024',
    }),

  // #Match authority (P1). Ticket JWS + telemetry HMAC key; at least 32 chars.
  // Unset = derived from ACCESS_TOKEN_SECRET (set a separate secret in production).
  MATCH_TICKET_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
  // 'true' retires the client-reported settle routes (T30/T31; flip with an MSV bump).
  AUTHORITY_V2_ENFORCED: z.enum(['true', 'false']).optional().default('false'),
  // #Soft launch (Dec 1-31): 'true' allows the Elimination position-multiplier
  // A/B test (EL-R15). Set 'false' at global launch.
  SOFT_LAUNCH: z.enum(['true', 'false']).optional().default('false'),

  // #M18 in-app purchases (Google Play). `fake` accepts made-up tokens and is
  // refused unless NODE_ENV is development or test (the server won't start).
  IAP_VALIDATOR: z.enum(['google', 'fake']).optional().default('google'),
  // Editor link tests on a shared test server (auth/fake-google-link.ts): 10-digit
  // Player IDs (comma / space separated) that may link a fake Google account.
  // Empty / unset = nobody. Refused at start on NODE_ENV=production.
  FAKE_GOOGLE_LINK_PLAYER_IDS: z.string().optional(),
  // Play app id + service-account key (file path or JSON). Unset = purchases 503.
  GOOGLE_PLAY_PACKAGE_NAME: z.string().optional(),
  GOOGLE_PLAY_SERVICE_ACCOUNT: z.string().optional(),
  // 'true' accepts licence-tester purchases (dev / staging only).
  IAP_ALLOW_TEST_PURCHASES: z
    .enum(['true', 'false'])
    .optional()
    .default('false'),
  // Play RTDN Pub/Sub push: OIDC audience + sender. Unset = /iap/google/rtdn is 404.
  IAP_RTDN_AUDIENCE: z.string().optional(),
  IAP_RTDN_SERVICE_ACCOUNT_EMAIL: z.string().optional(),

  // #M25 analytics transport (Nischay Q8). `log` (default): events go to the
  // server log only. `ga4`: also to GA4 by Measurement Protocol, one app
  // stream per platform; the Android pair is required, the iOS pair optional
  // (unset = iOS players' events stay in the log). Never log the secrets.
  ANALYTICS_SINK: z.enum(['log', 'ga4']).optional().default('log'),
  GA4_ANDROID_FIREBASE_APP_ID: z.string().optional(),
  GA4_ANDROID_API_SECRET: z.string().optional(),
  GA4_IOS_FIREBASE_APP_ID: z.string().optional(),
  GA4_IOS_API_SECRET: z.string().optional(),

  // #BF34b NEW-5 staff mailer (Maulik §98). `log` (default): mails go to the
  // server log only (dev / tests always). `smtp`: the Google Workspace SMTP
  // relay, staging / production only; Nischay sets the relay and the sending
  // account per environment. Never log these values.
  MAIL_TRANSPORT: z.enum(['log', 'smtp']).optional().default('log'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z
    .string()
    .optional()
    .refine((v) => v === undefined || /^\d{1,5}$/.test(v), {
      message: 'SMTP_PORT must be a port number',
    }),
  // 'true' = TLS from the start (465); otherwise STARTTLS is required (587).
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  // Comma-separated staff addresses per recipient role.
  MAIL_TO_LEAD: z.string().optional(),
  MAIL_TO_DESIGN: z.string().optional(),
  MAIL_TO_LIVE_OPS_MANAGER: z.string().optional(),
  MAIL_TO_ANALYTICS: z.string().optional(),
  MAIL_RATE_PER_HOUR: z
    .string()
    .optional()
    .refine((v) => v === undefined || /^[1-9]\d{0,3}$/.test(v), {
      message: 'MAIL_RATE_PER_HOUR must be a whole number 1-9999',
    }),

  // #BF34b NEW-14 push image bucket (Nischay). Optional; until all three are
  // set and the bucket store is added, uploads answer 503. Never log these.
  NOTIF_IMAGE_BUCKET: z.string().optional(),
  NOTIF_IMAGE_PUBLIC_BASE_URL: z
    .string()
    .optional()
    .refine((v) => v === undefined || v === '' || /^https:\/\//.test(v), {
      message: 'NOTIF_IMAGE_PUBLIC_BASE_URL must start with https://',
    }),
  NOTIF_IMAGE_BUCKET_CREDENTIALS: z.string().optional(),

  // #BF34b #3 / #15 warehouse reader (Maulik §101.2). `none` (default): admin
  // analytics reads say "not connected". `fixture`: sample rows for dev /
  // tests, refused in production. The BigQuery reader comes with A26.
  WAREHOUSE_SOURCE: z.enum(['none', 'fixture']).optional(),

  // #M28 R2 A27 Vivox server tokens (Unity Dashboard › Vivox). Optional: until
  // all three are set, POST /vivox/token answers 503 VIVOX_NOT_CONFIGURED.
  // The key is server-side only: never log it, return it or commit it.
  VIVOX_ISSUER: z.string().optional(),
  VIVOX_DOMAIN: z.string().optional(),
  VIVOX_TOKEN_KEY: z.string().optional(),

  // #HTTP API rate limiting (Nest Throttler)
  THROTTLE_SHORT_TTL_MS: z.string().min(1, 'Throttle short ttl is required!'),
  THROTTLE_SHORT_LIMIT: z.string().min(1, 'Throttle short limit is required!'),
  THROTTLE_TTL_MS: z.string().min(1, 'Throttle ttl is required!'),
  THROTTLE_LIMIT: z.string().min(1, 'Throttle limit is required!'),
});

/** Cross-field rules; errors sit on a field path so `validate` reports them. */
const CheckedEnvSchema = EnvSchema.superRefine((env, ctx) => {
  // X-Forwarded-Proto is only read from a trusted proxy.
  if (env.HTTPS_ONLY === 'true' && trustsNoProxy(env.TRUST_PROXY)) {
    ctx.addIssue({
      code: 'custom',
      path: ['TRUST_PROXY'],
      message: 'HTTPS_ONLY=true needs TRUST_PROXY (the TLS proxy hop or IPs)',
    });
  }
  // ANALYTICS_SINK=ga4 needs the Android stream (fail closed: no start).
  if (env.ANALYTICS_SINK === 'ga4') {
    for (const key of [
      'GA4_ANDROID_FIREBASE_APP_ID',
      'GA4_ANDROID_API_SECRET',
    ] as const) {
      if (!env[key]?.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `ANALYTICS_SINK=ga4 needs ${key}`,
        });
      }
    }
  }
  // Fake Google link list (auth/fake-google-link.ts): 10-digit Player IDs only, never on production.
  const fakeLinkIds = (env.FAKE_GOOGLE_LINK_PLAYER_IDS ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (fakeLinkIds.some((id) => !/^\d{10}$/.test(id))) {
    ctx.addIssue({
      code: 'custom',
      path: ['FAKE_GOOGLE_LINK_PLAYER_IDS'],
      message: 'FAKE_GOOGLE_LINK_PLAYER_IDS takes 10-digit Player IDs only',
    });
  }
  if (fakeLinkIds.length > 0 && env.NODE_ENV === 'production') {
    ctx.addIssue({
      code: 'custom',
      path: ['FAKE_GOOGLE_LINK_PLAYER_IDS'],
      message: 'FAKE_GOOGLE_LINK_PLAYER_IDS is refused on NODE_ENV=production',
    });
  }
  // BF34b NEW-5: real email only off dev / tests, with a host and a sender.
  if (env.MAIL_TRANSPORT === 'smtp') {
    if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'MAIL_TRANSPORT=smtp is not allowed on development / test',
      });
    }
    for (const key of ['SMTP_HOST', 'MAIL_FROM'] as const) {
      if (!env[key]?.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `MAIL_TRANSPORT=smtp needs ${key}`,
        });
      }
    }
  }
  // BF34b: fixture analytics rows never reach production.
  if (env.WAREHOUSE_SOURCE === 'fixture' && env.NODE_ENV === 'production') {
    ctx.addIssue({
      code: 'custom',
      path: ['WAREHOUSE_SOURCE'],
      message: 'WAREHOUSE_SOURCE=fixture is not allowed in production',
    });
  }
  // SMTP login is both or neither (the relay may allow by IP instead).
  if (Boolean(env.SMTP_USER?.trim()) !== Boolean(env.SMTP_PASS)) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_PASS'],
      message: 'set both SMTP_USER and SMTP_PASS, or neither',
    });
  }
  // An iOS pair is both or neither.
  if (
    Boolean(env.GA4_IOS_FIREBASE_APP_ID?.trim()) !==
    Boolean(env.GA4_IOS_API_SECRET?.trim())
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['GA4_IOS_API_SECRET'],
      message:
        'set both GA4_IOS_FIREBASE_APP_ID and GA4_IOS_API_SECRET, or neither',
    });
  }
});

function trustsNoProxy(value: string): boolean {
  try {
    return parseTrustProxy(value) === false;
  } catch {
    return false; // the field check already reports a bad value
  }
}

export type EnvSchemaType = z.infer<typeof EnvSchema>;

/** Validates process env against the Zod schema; throws with field errors on failure. */
export const validate = (config: Record<string, unknown>) => {
  const result = CheckedEnvSchema.safeParse(config);

  if (!result.success) {
    const errors = z.treeifyError(result.error);

    if (errors && errors.properties) {
      const errs: Record<string, string> = {};

      for (let e of Object.keys(errors.properties)) {
        errs[e] = errors.properties[e].errors.join(',');
      }

      throw new Error(
        'Invalid environment configuration: ' + JSON.stringify(errs),
      );
    }
  }

  return result.data as Record<string, any>;
};
