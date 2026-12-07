export enum QueueName {
  GAME_DATA_TRXN = 'gameDataTrxn',
  PRESENCE_REAPER = 'presenceReaper',
}

export enum JobName {
  CREATE_DEFAULT_ASSET_TRXNS = 'createDefautlGameDataTrxns',
  CREATE_ASSET_TRXNS = 'createGameDataTrxns',
  SWEEP_PRESENCE_DEADLINES = 'sweepPresenceDeadlines',
}
