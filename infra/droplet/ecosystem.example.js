// Template for /var/www/sultanx/ecosystem.config.js on the droplet.
// Copy it there, fill in real values, chmod 600. The real file holds every secret:
// never commit it (ecosystem.config.js is gitignored) and never paste it anywhere.
// "// …" lines mean: add the rest of that app's variables.
// user-api variable names: apps/user-api/src/config/env/env.validation.ts
const BASE = '/var/www/sultanx';

const common = {
  script: 'dist/main.js',
  exec_mode: 'fork',
  instances: 1, // user-api runs cron jobs + BullMQ workers: never more than 1
  autorestart: true,
  kill_timeout: 10000, // give queues and sockets time to close
  time: true, // timestamps in pm2 logs
};
// Limits for a 1 GB droplet. On 2 GB: user-api 512 / '600M', admin-api 256 / '320M'.
const userApi = { ...common, node_args: '--max-old-space-size=320', max_memory_restart: '400M' };
const adminApi = { ...common, node_args: '--max-old-space-size=192', max_memory_restart: '260M' };

module.exports = {
  apps: [
    // ---------------- DEV ----------------
    {
      ...userApi,
      name: 'user-api-dev',
      cwd: `${BASE}/dev/user-api/current`,
      env: {
        NODE_ENV: 'development',
        PORT: '5001',
        TRUST_PROXY: '1', // Nginx is the one proxy hop
        HTTPS_ONLY: 'true',
        MONGODB_URI: '<dev mongodb uri>',
        REDIS_HOST: '<dev redis host>',
        REDIS_PORT: '<dev redis port>',
        REDIS_USERNAME: '<dev redis user>',
        REDIS_PASSWORD: '<dev redis password>',
        ACCESS_TOKEN_SECRET: '<dev access secret>', // same value in admin-api-dev
        REFRESH_TOKEN_SECRET: '<dev refresh secret>',
        // … all other user-api variables (Google, Firebase, IAP, SMTP, GA4, throttles…)
      },
    },
    {
      ...adminApi,
      name: 'admin-api-dev',
      cwd: `${BASE}/dev/admin-api/current`,
      env: {
        NODE_ENV: 'development',
        PORT: '5002',
        MONGODB_URI: '<dev mongodb uri>', // same DB as user-api-dev
        REDIS_HOST: '<dev redis host>', // same Redis as user-api-dev
        REDIS_PORT: '<dev redis port>',
        REDIS_USERNAME: '<dev redis user>',
        REDIS_PASSWORD: '<dev redis password>',
        ACCESS_TOKEN_SECRET: '<dev access secret>', // MUST match user-api-dev
        REFRESH_TOKEN_SECRET: '<dev refresh secret>',
        ALLOWED_ORIGINS: 'https://admin-dev.sultanxgame.com',
        GAME_API_URL: 'https://api-dev.sultanxgame.com', // https, not 127.0.0.1 (HTTPS_ONLY answers 426)
        // … all other admin-api variables (LARA_*, DEFAULT_LANGUAGE, token expiry…)
      },
    },

    // ---------------- STAGING ----------------
    {
      ...userApi,
      name: 'user-api-staging',
      cwd: `${BASE}/staging/user-api/current`,
      env: {
        NODE_ENV: 'staging',
        PORT: '5003',
        TRUST_PROXY: '1',
        HTTPS_ONLY: 'true',
        MONGODB_URI: '<staging mongodb uri>',
        REDIS_HOST: '<staging redis host>', // a different Redis from dev
        // … staging values for everything, NEW secrets (don't reuse dev's)
      },
    },
    {
      ...adminApi,
      name: 'admin-api-staging',
      cwd: `${BASE}/staging/admin-api/current`,
      env: {
        NODE_ENV: 'staging',
        PORT: '5004',
        MONGODB_URI: '<staging mongodb uri>',
        REDIS_HOST: '<staging redis host>',
        ACCESS_TOKEN_SECRET: '<staging access secret>', // MUST match user-api-staging
        ALLOWED_ORIGINS: 'https://admin-staging.sultanxgame.com',
        GAME_API_URL: 'https://api-staging.sultanxgame.com',
        // …
      },
    },
  ],
};
