import type { ConfigKey } from '@/modules/config/keys/registry';
import type { ConfigEntryStatus } from '@/modules/config/types/config.types';

/** Role names as the admin shows them (shared enum, M26a). */
export type StaffRoleName =
  | 'ADMIN'
  | 'LIVE_OPS'
  | 'DESIGN'
  | 'MARKETING'
  | 'VIEWER'
  | 'LEAD'
  | 'SUPPORT'
  | 'QA';

/** One row of `GET /config/admin`. */
export interface ConfigKeySummary {
  key: ConfigKey;
  description: string;
  /** Roles that may draft and activate (ADMIN always may). */
  editors: StaffRoleName[];
  /** True when some changes of this key need LEAD approval. */
  approval_rules: boolean;
  active_version: number;
  drafts: number;
}

/** One stored version, without its payload unless asked for. */
export interface ConfigVersionView {
  key: ConfigKey;
  version: number;
  status: ConfigEntryStatus | 'default';
  payload?: unknown;
  created_by: string | null;
  created_at: string | null;
  activated_by: string | null;
  activated_at: string | null;
  retired_at: string | null;
  reason: string | null;
  approved_by: string | null;
  approved_at: string | null;
  approval_reason: string | null;
  /**
   * BF68 B2: the live version this draft was made from (0 = the registry
   * default); null on a version stored before the field.
   * An editor starts from a draft only while this is still the live version.
   */
  base_version: number | null;
  /** Why activating it now needs LEAD approval; null when it does not. */
  approval_required: string | null;
}

/** `POST /config/admin/:key/validate`. */
export type ConfigValidation =
  | { valid: true; approval_required: string | null }
  | { valid: false; issues: Array<{ path: string; message: string }> };
