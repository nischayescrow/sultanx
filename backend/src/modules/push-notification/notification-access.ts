import { UserRole } from '@/modules/user/schemas/user.schema';

export type PushPermission =
  | 'read'
  | 'writeCampaign'
  | 'writeTemplate'
  | 'groupWrite'
  | 'test'
  | 'reschedule'
  | 'pause'
  | 'approve'
  | 'emergency'
  | 'guardrailWrite';

const ALL: PushPermission[] = [
  'read',
  'writeCampaign',
  'writeTemplate',
  'groupWrite',
  'test',
  'reschedule',
  'pause',
  'approve',
  'emergency',
  'guardrailWrite',
];

const READ: PushPermission[] = ['read'];

/**
 * Custom player groups are not in the GDD (segments change through analytics
 * review), so only ADMIN may create or edit them; editors can still target one.
 */
const EDITOR: PushPermission[] = [
  'read',
  'writeCampaign',
  'writeTemplate',
  'test',
];

const MATRIX: Record<number, PushPermission[]> = {
  [UserRole.ADMIN]: ALL,
  [UserRole.LIVE_OPS]: [...EDITOR, 'reschedule', 'pause'],
  [UserRole.MARKETING]: EDITOR,
  [UserRole.VIEWER]: READ,
  [UserRole.LEAD]: [...READ, 'approve'],
};

export const canPush = (role: number | null | undefined, action: PushPermission) =>
  (MATRIX[role ?? -1] ?? []).includes(action);

export const permissionForRequest = (method: string, url: string): PushPermission => {
  if (method.toUpperCase() === 'GET') return 'read';
  const path = url.split('?')[0];
  if (path.includes('killswitch')) return 'emergency';
  if (path.includes('guardrails')) return 'guardrailWrite';
  if (path.includes('/approve/') || path.includes('/return/')) return 'approve';
  if (path.includes('reschedule')) return 'reschedule';
  if (path.includes('/pause/') || path.includes('/resume/')) return 'pause';
  if (path.includes('test')) return 'test';
  if (path.includes('template')) return 'writeTemplate';
  if (path.includes('/group')) return 'groupWrite';
  return 'writeCampaign';
};
