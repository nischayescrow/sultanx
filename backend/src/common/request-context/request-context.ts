import { AsyncLocalStorage } from 'node:async_hooks';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';

export type RequestContextStore = {
  userId?: string;
  lang?: Language;
};

export const requestContext = new AsyncLocalStorage<RequestContextStore>();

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

export function setContextLang(userId: string, lang: Language): void {
  const store = requestContext.getStore();
  if (!store) return;
  if (store.userId && store.userId !== userId) return;
  store.userId = userId;
  store.lang = lang;
}
