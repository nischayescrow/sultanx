import type {
  SignInMethod,
  ViewerListSource,
} from '../../settings/types/settings.types';
import type { PlayerReportSummary } from '../../player-report/types/player-report.types';
import type { LedgerListItem } from '../../wallet/types/wallet.type';

/** When a Captain was last seen and on which app build. */
export type PlayerActivity = {
  /** Latest play session heartbeat; null when none in the last 90 days. */
  last_seen_at: string | null;
  /** From the latest push device token; null when the Captain has no push token. */
  app_version: string | null;
  app_platform: string | null;
  app_version_seen_at: string | null;
  /** What the server does not know for this Captain. */
  missing: ('last_seen' | 'app_version')[];
};

/** ADM-17b Player record (BF34a #10 + NEW-9). */
export type PlayerRecordView = {
  player: {
    player_id: string;
    username: string | null;
    account_status: 'active' | 'blocked' | null;
    banned_at: string | null;
    is_test_account: boolean;
    created_at: string | null;
    platform: 'android' | 'ios' | null;
  };
  sign_in: { methods: SignInMethod[] };
  activity: PlayerActivity;
  wallet: {
    balances: { rc: number; rg: number };
    /** Lifetime RC earned (ECO-03). */
    fortune: number;
    /** Newest first; pass `next_cursor` as `cursor` for the next page. */
    ledger: { data: LedgerListItem[]; next_cursor: string | null };
  };
  refunds: {
    window_days: number;
    /** RG pack refunds in the window. */
    rg_refunds: number;
    /** M18b review flag (2+ refunds in 90 days); null = never flagged. */
    review: {
      state: string;
      reason: string;
      refunds_90d: number;
      flagged_at: string | null;
      last_refund_at: string | null;
    } | null;
  };
  /** Newest first, up to 50. */
  name_history: {
    name: string;
    changed_at: string | null;
    kind: string | null;
  }[];
  rename_cards: number;
  subscriptions: {
    kind: string;
    product_id: string;
    state: string;
    started_at: string | null;
    expires_at: string | null;
    auto_renewing: boolean | null;
  }[];
  reports: PlayerReportSummary;
  /** NEW-9: the Captain's viewer-list choice, read only. */
  privacy: { appear_in_viewer_lists: boolean; source: ViewerListSource };
};

/** ADM-17a row. */
export type PlayerSummaryRow = {
  player_id: string;
  username: string | null;
  account_status: 'active' | 'blocked' | null;
  created_at: string | null;
  sign_in: SignInMethod[];
  last_seen_at: string | null;
  app_version: string | null;
};
