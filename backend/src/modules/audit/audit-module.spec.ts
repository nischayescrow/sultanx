import * as fs from 'fs';
import * as path from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ACCESS_KEY, type AccessRule } from '@/common/access/access.decorators';
import {
  AUDIT_MODULES,
  auditModuleOf,
  isAuditModule,
  moduleQuery,
  rowModule,
} from './audit-module';

type Ctor = { prototype: Record<string, unknown> } & object;

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v ?? '']).map((p) => String(p));

const join = (...parts: string[]) =>
  '/' +
  parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');

/** Every admin BFF route the global AuditInterceptor logs (writes, not public). */
function auditedRoutes(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.controller.ts')) files.push(p);
    }
  };
  walk(path.join(__dirname, '..', '..'));
  const routes = new Set<string>();
  for (const file of files) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const exp of Object.values(mod)) {
      if (typeof exp !== 'function') continue;
      const ctl = exp as unknown as Ctor;
      const base = Reflect.getMetadata(PATH_METADATA, ctl) as unknown;
      if (base === undefined) continue;
      const classRule = Reflect.getMetadata(ACCESS_KEY, ctl) as
        | AccessRule
        | undefined;
      for (const name of Object.getOwnPropertyNames(ctl.prototype)) {
        const fn = ctl.prototype[name];
        if (name === 'constructor' || typeof fn !== 'function') continue;
        const sub = Reflect.getMetadata(PATH_METADATA, fn) as unknown;
        if (sub === undefined) continue;
        const rule =
          (Reflect.getMetadata(ACCESS_KEY, fn) as AccessRule | undefined) ??
          classRule;
        if (rule?.kind === 'public') continue;
        const verb = RequestMethod[
          Reflect.getMetadata(METHOD_METADATA, fn) as number
        ] as string;
        if (['GET', 'HEAD', 'OPTIONS'].includes(verb)) continue;
        for (const b of asList(base))
          for (const s of asList(sub)) routes.add(`${verb} ${join(b, s)}`);
      }
    }
  }
  return [...routes].sort();
}

describe('ADM-39 audit module = admin menu area (Maulik §103 #2)', () => {
  it('uses the admin menu areas', () => {
    expect([...AUDIT_MODULES]).toEqual([
      'liveops',
      'design',
      'progression',
      'catalog',
      'store',
      'players',
      'social',
      'notifications',
      'audit',
    ]);
  });

  it('every audited admin route has a module', () => {
    const routes = auditedRoutes();
    expect(routes.length).toBeGreaterThan(30);
    // `admin/game-config/:key/...` rows carry `admin/game-config:<key>`.
    const missing = routes
      .map((r) => r.split(' ')[1])
      .filter((r) => !r.startsWith('/admin/game-config/:key'))
      .filter((r) => !isAuditModule(auditModuleOf(null, r)));
    expect(missing).toEqual([]);
  });

  it.each([
    ['config:lobby@v7', null, 'liveops'],
    ['admin/game-config:rank', '/admin/game-config/:key/draft', 'design'],
    ['admin/game-config:iap', null, 'store'],
    ['config:crew', null, 'social'],
    ['notif:campaign:abc', null, 'notifications'],
    ['inbox_notice:abc', null, 'players'],
    ['staff:abc:role', null, 'audit'],
    ['design_change:DCR-0001', null, 'design'],
    ['admin/store:1', '/admin/store/:id', 'store'],
    ['admin/car:1', '/admin/car/:id', 'catalog'],
    ['admin/crew:1', '/admin/crew/:id', 'social'],
    [null, '/admin/game-config/maintenance/emergency', 'liveops'],
    [null, '/admin/game-config/store-rest', 'design'],
    [null, '/admin/game-config/season_calendar/draft', 'progression'],
    [null, '/admin/notif/campaigns', 'notifications'],
    [null, '/v1/admin/killswitch', 'notifications'],
    [null, '/missions/seed', 'progression'],
    // EV-025: DriftGame's crew routes the admin panel calls.
    [null, '/crew/admin/:id/members/:playerId', 'social'],
  ])('%s %s → %s', (target, route, module) => {
    expect(auditModuleOf(target, route)).toBe(module);
  });

  it('old rows are mapped on read; a current stored module is kept', () => {
    expect(rowModule({ module: 'lobby_config', target: 'config:lobby' })).toBe(
      'liveops',
    );
    expect(rowModule({ module: null, target: 'config:rank' })).toBe('design');
    expect(rowModule({ module: 'store', target: 'config:rank' })).toBe('store');
    expect(rowModule({ module: 'other', route: '/admin/nope' })).toBeNull();
  });

  it('moduleQuery: stored module, else unmapped rows by target or route', () => {
    const q = moduleQuery('design') as { $or: Record<string, unknown>[] };
    expect(q.$or[0]).toEqual({ module: 'design' });
    expect(q.$or[1].module).toEqual({ $nin: [...AUDIT_MODULES] });
    const text = JSON.stringify(q);
    expect(text).toContain('rank');
    expect(text).toContain('design_change');
  });
});
