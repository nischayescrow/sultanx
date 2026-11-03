import { ModelDefinition } from '@nestjs/mongoose';
import { User, UserSchema } from '@/modules/user/schemas/user.schema';
import {
  UserNameHistory,
  UserNameHistorySchema,
} from '@/modules/user/schemas/user-name-history.schema';
import {
  UserAuthProvider,
  UserAuthProviderSchema,
} from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import {
  GameSetting,
  GameSettingSchema,
} from '@/modules/game-setting/schemas/game-setting.schema';
import {
  PlaySession,
  PlaySessionSchema,
} from '@/modules/play-session/schemas/play-session.schema';
import {
  MatchTelemetry,
  MatchTelemetrySchema,
} from '@/modules/telemetry/schemas/match-telemetry.schema';
import {
  WalletTransaction,
  WalletTransactionSchema,
} from '@/modules/wallet/schemas/wallet-transaction.schema';
import {
  DailyCounter,
  DailyCounterSchema,
} from '@/modules/wallet/schemas/daily-counter.schema';
import {
  RewardGrant,
  RewardGrantSchema,
} from '@/modules/reward-grant/schemas/reward-grant.schema';
import {
  TrainingBest,
  TrainingBestSchema,
} from '@/modules/match-settle/schemas/training-best.schema';
import {
  DailyClaim,
  DailyClaimSchema,
} from '@/modules/daily-reward/schemas/daily-claim.schema';
import {
  LxpBoost,
  LxpBoostSchema,
} from '@/modules/lxp-boost/schemas/lxp-boost.schema';
import {
  LobbyPopupState,
  LobbyPopupStateSchema,
} from '@/modules/lobby-popup/schemas/lobby-popup-state.schema';
import {
  MatchmakingEntry,
  MatchmakingEntrySchema,
} from '@/modules/matchmaking/schemas/matchmaking-entry.schema';
import {
  AntiCheatFlag,
  AntiCheatFlagSchema,
} from '@/modules/anti-cheat/schemas/anti-cheat-flag.schema';
import {
  AchievementProgressTrxn,
  AchievementProgressTrxnSchema,
} from '@/modules/achievement-progress-trxn/schemas/achievement-progress-trxn.schema';
import {
  MissionProgressTransaction,
  MissionProgressTransactionSchema,
} from '@/modules/mission-progress-transactions/schemas/mission-progress-transaction.schema';
import {
  PlayerReport,
  PlayerReportSchema,
  ReportCase,
  ReportCaseSchema,
} from '@/modules/player-report/schemas/player-report.schema';
import {
  PlateBid,
  PlateBidSchema,
} from '@/modules/plate-auction/schemas/plate-bid.schema';
import {
  MatchHistory,
  MatchHistorySchema,
} from '@/modules/match-history/schemas/match-history.schema';
import {
  MatchPlayerData,
  MatchPlayerDataSchema,
} from '@/modules/match-player-data/schemas/match-players-data.schema';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from '@/modules/player-inventory/schema/player-inventory.schema';
import {
  AchievementProgress,
  AchievementProgressSchema,
} from '@/modules/achievement-progress/schemas/achievement-progress.schema';
import {
  LevelProgress,
  LevelProgressSchema,
} from '@/modules/level-progress/schemas/level-progress.schema';
import {
  InboxMessage,
  InboxMessageSchema,
} from '@/modules/inbox/schemas/inbox-message.schema';
import { DataExport, DataExportSchema } from '../schemas/data-export.schema';

/**
 * Models this module reads or deletes for export and account purge. Each is
 * registered with its owner's schema object, so Mongoose reuses the owner's
 * model (no second model, no schema drift). Reviewed deviation from "go
 * through the owner's service": these modules have no per-user delete/read.
 */
export const ACCOUNT_DATA_MODELS: ModelDefinition[] = [
  { name: User.name, schema: UserSchema },
  { name: UserNameHistory.name, schema: UserNameHistorySchema },
  { name: UserAuthProvider.name, schema: UserAuthProviderSchema },
  { name: GameSetting.name, schema: GameSettingSchema },
  { name: PlaySession.name, schema: PlaySessionSchema },
  { name: MatchTelemetry.name, schema: MatchTelemetrySchema },
  { name: WalletTransaction.name, schema: WalletTransactionSchema },
  { name: DailyCounter.name, schema: DailyCounterSchema },
  { name: RewardGrant.name, schema: RewardGrantSchema },
  { name: TrainingBest.name, schema: TrainingBestSchema },
  { name: DailyClaim.name, schema: DailyClaimSchema },
  { name: LxpBoost.name, schema: LxpBoostSchema },
  { name: LobbyPopupState.name, schema: LobbyPopupStateSchema },
  { name: MatchmakingEntry.name, schema: MatchmakingEntrySchema },
  { name: AntiCheatFlag.name, schema: AntiCheatFlagSchema },
  { name: AchievementProgressTrxn.name, schema: AchievementProgressTrxnSchema },
  {
    name: MissionProgressTransaction.name,
    schema: MissionProgressTransactionSchema,
  },
  { name: PlayerReport.name, schema: PlayerReportSchema },
  { name: ReportCase.name, schema: ReportCaseSchema },
  { name: PlateBid.name, schema: PlateBidSchema },
  { name: MatchHistory.name, schema: MatchHistorySchema },
  { name: MatchPlayerData.name, schema: MatchPlayerDataSchema },
  { name: PlayerInventory.name, schema: PlayerInventorySchema },
  { name: AchievementProgress.name, schema: AchievementProgressSchema },
  { name: LevelProgress.name, schema: LevelProgressSchema },
  { name: InboxMessage.name, schema: InboxMessageSchema },
  { name: DataExport.name, schema: DataExportSchema },
];

export type OwnedRows = { model: string; field: string };

/**
 * Per-account state with no use once the account is gone; deleted on every
 * account deletion whatever OI-019 decides (G03 carry-in).
 */
export const ACCOUNT_STATE_ROWS: readonly OwnedRows[] = [
  { model: LobbyPopupState.name, field: 'userId' },
  { model: LxpBoost.name, field: 'userId' },
  { model: TrainingBest.name, field: 'userId' },
  { model: MatchmakingEntry.name, field: 'userId' },
  { model: DailyClaim.name, field: 'userId' },
  { model: AchievementProgressTrxn.name, field: 'userId' },
  { model: MissionProgressTransaction.name, field: 'userId' },
  { model: DataExport.name, field: 'userId' },
];

/**
 * Records that can outlive the account (ledgers, telemetry, moderation):
 * deleted only when `account_privacy.deletion_mode` is 'purge' (OI-019).
 * Play sessions and daily counters are not here: UserService's
 * `play-sessions` / `daily-counters` steps delete them on every deletion.
 */
export const ACCOUNT_RECORD_ROWS: readonly OwnedRows[] = [
  { model: WalletTransaction.name, field: 'userId' },
  { model: RewardGrant.name, field: 'userId' },
  { model: MatchTelemetry.name, field: 'userId' },
  { model: AntiCheatFlag.name, field: 'userId' },
  { model: PlayerReport.name, field: 'reporterId' },
  { model: ReportCase.name, field: 'reportedId' },
  { model: PlateBid.name, field: 'userId' },
];

/** Identity rows: deleted under both 'anonymise' and 'purge'. */
export const ACCOUNT_IDENTITY_ROWS: readonly OwnedRows[] = [
  { model: UserNameHistory.name, field: 'userId' },
];

/** Collections in the SET-14 export file, by section name. */
export const EXPORT_SECTIONS: readonly (OwnedRows & { section: string })[] = [
  { section: 'settings', model: GameSetting.name, field: 'userId' },
  { section: 'name_history', model: UserNameHistory.name, field: 'userId' },
  { section: 'inventory', model: PlayerInventory.name, field: 'userId' },
  { section: 'wallet_ledger', model: WalletTransaction.name, field: 'userId' },
  { section: 'reward_grants', model: RewardGrant.name, field: 'userId' },
  { section: 'daily_reward_claims', model: DailyClaim.name, field: 'userId' },
  { section: 'lxp_boosts', model: LxpBoost.name, field: 'userId' },
  { section: 'level_progress', model: LevelProgress.name, field: 'userId' },
  {
    section: 'achievement_progress',
    model: AchievementProgress.name,
    field: 'userId',
  },
  { section: 'matches', model: MatchPlayerData.name, field: 'userId' },
  { section: 'training_bests', model: TrainingBest.name, field: 'userId' },
  { section: 'play_sessions', model: PlaySession.name, field: 'userId' },
  { section: 'plate_bids', model: PlateBid.name, field: 'userId' },
  { section: 'inbox', model: InboxMessage.name, field: 'userId' },
];
