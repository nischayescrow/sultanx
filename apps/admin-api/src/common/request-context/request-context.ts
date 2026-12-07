import { AsyncLocalStorage } from 'node:async_hooks';
import type { AuditDraft } from '@/modules/audit/types/audit.types';

export type RequestContextStore = {
  /** Audit row for the current admin write (set by AuditInterceptor). */
  audit?: AuditDraft;
};

export const requestContext = new AsyncLocalStorage<RequestContextStore>();
