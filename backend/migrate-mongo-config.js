import 'dotenv/config';

const config = {
  mongodb: {
    url: process.env.MONGODB_URI,
    options: {
      appName: 'driftgame-migrations',
      serverSelectionTimeoutMS: 30000,
    },
  },

  migrationsDir: 'migrations',

  changelogCollectionName: 'migration_changelog',

  lockCollectionName: 'migration_lock',

  lockTtl: 0,

  migrationFileExtension: '.js',

  useFileHash: false,

  moduleSystem: 'commonjs',
};

export default config;
