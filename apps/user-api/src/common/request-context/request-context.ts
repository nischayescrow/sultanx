import { AsyncLocalStorage } from 'node:async_hooks';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import type { AdminAuditDraft } from '@/modules/admin-audit/types/admin-audit.types';

export type RequestContextStore = {
  userId?: string;
  lang?: Language;
  /** Audit row for the current `@AdminOnly` call (set by AdminAuditInterceptor). */
  adminAudit?: AdminAuditDraft;
};

export const requestContext = new AsyncLocalStorage<RequestContextStore>();

/** Coerces unknown values to a supported game language enum, or undefined. */
export function parseLanguage(value: unknown): Language | undefined {
  if (value === Language.ENGLISH || value === Language.ARABIC) {
    return value;
  }
  return undefined;
}

/** Current-user lang from the request CLS store. Other user ids always miss. */
export function getContextLang(userId?: string): Language | undefined {
  const store = requestContext.getStore();
  if (!store?.lang || !userId || store.userId !== userId) {
    return undefined;
  }
  return store.lang;
}

/** Stores language on the current request store when user id matches (or unset). */
export function setContextLang(userId: string, lang: Language): void {
  const store = requestContext.getStore();
  if (!store) return;
  if (store.userId && store.userId !== userId) return;
  store.userId = userId;
  store.lang = lang;
}
