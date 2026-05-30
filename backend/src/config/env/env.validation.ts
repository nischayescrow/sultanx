import * as z from 'zod';

const EnvSchema = z.object({
  PORT: z.string().min(1, 'Port is required!'),

  // # MOngoDB
  MONGODB_URI: z.string().min(1, 'MongoDb URL is required!'),

  // #Redis
  REDIS_URI: z.string().min(1, 'Redis URL is required!'),
  REDIS_HOST: z.string().min(1, 'Redis host is required!'),
  REDIS_PORT: z.string().min(1, 'Redis port is required!'),
  REDIS_USERNAME: z.string().min(1, 'Redis user is required!'),
  REDIS_PASSWORD: z.string().min(1, 'Redis pasword is required!'),
  CACHE_TTL: z.string().min(1, 'Redis cache ttl is required!'),

  // # Google Local client
  GOOGLE_CLIENT_ID: z.string().min(1, 'Google client id is required!'),
  GOOGLE_CLIENT_SECRET: z.string().min(1, 'Google client secret is required!'),

  // # Tocken
  ACCESS_TOKEN_SECRET: z.string().min(1, 'Access token secret is required!'),
  ACCESS_EXPIRES_AT_MS: z.string().min(1, 'Access token expiry is required!'),
  REFRESH_TOKEN_SECRET: z.string().min(1, 'Refresh token is required!'),
  REFRESH_EXPIRES_AT_MS: z.string().min(1, 'Refresh token is required!'),

  // #Firebase FCM
  FIREBASE_PROJECT_ID: z.string().min(1, 'Firebase project id is required!'),
  FIREBASE_CLIENT_EMAIL: z
    .string()
    .min(1, 'Firebase project client email is required!'),
  FIREBASE_PRIVATE_KEY: z
    .string()
    .min(1, 'Firebase project private key is required!'),

  // #Facebook App Credentials
  FACEBOOK_APP_ID: z.string().min(1, 'Facebook app id is required!'),
  FACEBOOK_APP_SECRET: z.string().min(1, 'Facebook app secret is required!'),

  // #Player Level constants
  LEVEL_BASE_XP: z.string().min(1, 'Player Level base is required!'),
  LEVEL_MUTIPLIER: z.string().min(1, 'Player Level multiplier is required!'),

  //#Langauge
  DEFAULT_LANGUAGE: z.string().min(1, 'Default langauge is required!'),

  DEFAULT_INVENTORY_ASSETS: z
    .string()
    .min(1, 'Default assets ids are required!'),
});

export type EnvSchemaType = z.infer<typeof EnvSchema>;

export const validate = (config: Record<string, unknown>) => {
  const result = EnvSchema.safeParse(config);

  if (!result.success) {
    const errors = z.treeifyError(result.error);

    if (errors && errors.properties) {
      const errs: Record<string, string> = {};

      for (let e of Object.keys(errors.properties)) {
        errs[e] = errors.properties[e].errors.join(',');
      }

      console.error('EnvConfigErrors: ', errs);
    }

    throw new Error('Invalid environment configuration');
  }

  return result.data as Record<string, any>;
};
