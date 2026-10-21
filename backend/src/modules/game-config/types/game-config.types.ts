import type {
  ConfigKey,
  ConfigPayload,
} from '../driftgame/config/keys/registry';

/** Same values as DriftGame `ConfigEntryStatus`. */
export enum ConfigEntryStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  RETIRED = 'retired',
}

export interface ConfigVersion<K extends ConfigKey = ConfigKey> {
  key: K;
  /** 0 = DriftGame's registry default (no entry stored yet). */
  version: number;
  payload: ConfigPayload<K>;
}

/** Pub/sub message on `config:changed`, as DriftGame expects it. */
export interface ConfigChangedMessage {
  key: string;
  version: number;
}

export interface ConfigActor {
  actorId?: string | null;
  reason?: string | null;
}

/**
 * Extra rule a key enforces on top of its zod schema (DriftGame registers the
 * same ones). Runs on draft and again on activation. Throws to reject.
 */
export type ConfigTransitionGuard<K extends ConfigKey = ConfigKey> = (
  next: ConfigPayload<K>,
  current: ConfigPayload<K>,
  at: Date,
) => void | Promise<void>;
