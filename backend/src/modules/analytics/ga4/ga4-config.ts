import { DevicePlatform } from '@/modules/user/schemas/user.schema';

type Env = Record<string, string | undefined>;

/** One GA4 app data stream (Firebase App ID + Measurement Protocol API secret). */
export interface Ga4Stream {
  firebaseAppId: string;
  apiSecret: string;
}

export interface AnalyticsSinkConfig {
  /** `log` (default): events go to the server log only. `ga4`: also to GA4. */
  sink: 'log' | 'ga4';
  /** One stream per platform (Nischay Q8): a wrong-platform App ID is dropped silently by GA4. */
  streams: Partial<Record<DevicePlatform, Ga4Stream>>;
}

function stream(appId?: string, secret?: string): Ga4Stream | undefined {
  const firebaseAppId = appId?.trim();
  const apiSecret = secret?.trim();
  return firebaseAppId && apiSecret ? { firebaseAppId, apiSecret } : undefined;
}

/**
 * M25: reads the analytics sink env (Nischay Q8).
 * - `ANALYTICS_SINK=log|ga4`, default `log`.
 * - `ga4` needs the Android pair (`GA4_ANDROID_FIREBASE_APP_ID` +
 *   `GA4_ANDROID_API_SECRET`). Without it the server does not start (env
 *   validation); this reader also fails closed (`log`) if called without it.
 * - The iOS pair is optional: without it iOS players' events stay in the log.
 */
export function readAnalyticsSinkConfig(
  env: Env = process.env,
): AnalyticsSinkConfig {
  const android = stream(
    env.GA4_ANDROID_FIREBASE_APP_ID,
    env.GA4_ANDROID_API_SECRET,
  );
  const ios = stream(env.GA4_IOS_FIREBASE_APP_ID, env.GA4_IOS_API_SECRET);
  if (env.ANALYTICS_SINK !== 'ga4' || !android) {
    return { sink: 'log', streams: {} };
  }
  const streams: AnalyticsSinkConfig['streams'] = {
    [DevicePlatform.ANDROID]: android,
  };
  if (ios) streams[DevicePlatform.IOS] = ios;
  return { sink: 'ga4', streams };
}
