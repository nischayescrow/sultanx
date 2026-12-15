import type { ConfigKey, ConfigPayload } from '../keys/registry';

export enum ConfigEntryStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  RETIRED = 'retired',
}

export interface ConfigVersion<K extends ConfigKey = ConfigKey> {
  key: K;
  version: number;
  payload: ConfigPayload<K>;
}

export interface ConfigSnapshotRef {
  snapshot_id: string;
  versions: Partial<Record<ConfigKey, number>>;
}

/** Pub/sub message on `config:changed`. */
export interface ConfigChangedMessage {
  key: string;
  version: number;
}

/**
 * Extra rule a key enforces on top of its zod schema, e.g. the Prosperity
 * Index step limit. Runs when a draft is created and again at activation,
 * against the payload active at that moment. Throws to reject.
 */
export type ConfigTransitionGuard<K extends ConfigKey = ConfigKey> = (
  next: ConfigPayload<K>,
  current: ConfigPayload<K>,
  at: Date,
) => void | Promise<void>;

/**
 * Server-set fields of a payload (BF61 A2-I4), applied before the guards
 * when a draft is checked or saved and again at activation. Returns `next`
 * itself when nothing changes.
 */
export type ConfigPayloadStamp<K extends ConfigKey = ConfigKey> = (
  next: ConfigPayload<K>,
  current: ConfigPayload<K>,
  at: Date,
) => ConfigPayload<K>;

export interface ConfigActor {
  actorId?: string | null;
  reason?: string | null;
}
