import * as fs from 'fs';
import * as path from 'path';
import {
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { AdminAuditInterceptor } from '@/common/interceptors/admin-audit.interceptor';
import { CONFIG_REGISTRY } from '../config/keys/registry';
import {
  AUDIT_MODULES,
  CONFIG_KEY_MODULE,
  auditModuleOf,
  isAuditModule,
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

const isAudited = (target: object) =>
  (
    (Reflect.getMetadata(INTERCEPTORS_METADATA, target) as
      | unknown[]
      | undefined) ?? []
  ).includes(AdminAuditInterceptor);

/** Every route that writes an audit row (`@AdminOnly` → AdminAuditInterceptor). */
function auditedRoutes(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.controller.ts')) files.push(p);
    }
  };
  walk(path.join(__dirname, '..'));
  const routes = new Set<string>();
  for (const file of files) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const exp of Object.values(mod)) {
      if (typeof exp !== 'function') continue;
      const ctl = exp as unknown as Ctor;
      const base = Reflect.getMetadata(PATH_METADATA, ctl) as unknown;
      if (base === undefined) continue;
      const classAudited = isAudited(ctl);
      for (const name of Object.getOwnPropertyNames(ctl.prototype)) {
        const fn = ctl.prototype[name];
        if (name === 'constructor' || typeof fn !== 'function') continue;
        const sub = Reflect.getMetadata(PATH_METADATA, fn) as unknown;
        if (sub === undefined) continue;
        if (!classAudited && !isAudited(fn)) continue;
        const verb = RequestMethod[
          Reflect.getMetadata(METHOD_METADATA, fn) as number
        ] as string;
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

  it('every config key has a module, and no unknown key is listed', () => {
    const keys = Object.keys(CONFIG_REGISTRY).sort();
    expect(keys.filter((k) => !CONFIG_KEY_MODULE[k])).toEqual([]);
    expect(
      Object.keys(CONFIG_KEY_MODULE).filter((k) => !keys.includes(k)),
    ).toEqual([]);
    for (const key of keys) {
      expect(isAuditModule(auditModuleOf(`config:${key}`))).toBe(true);
      expect(auditModuleOf(null, `/config/admin/${key}/drafts`)).toBe(
        CONFIG_KEY_MODULE[key],
      );
    }
  });

  it('every audited admin route has a module', () => {
    const routes = auditedRoutes();
    expect(routes.length).toBeGreaterThan(50);
    // `config/admin/:key/...` rows always carry `config:<key>` (checked above).
    const missing = routes
      .map((r) => r.split(' ')[1])
      .filter((r) => !r.startsWith('/config/admin/:key/'))
      .filter((r) => !isAuditModule(auditModuleOf(null, r)));
    expect(missing).toEqual([]);
  });

  it.each([
    ['config:lobby', null, 'liveops'],
    ['config:lobby@v7', null, 'liveops'],
    ['config:lobby.modes', null, 'liveops'],
    ['config:maintenance', null, 'liveops'],
    ['config:prosperity@v3', null, 'liveops'],
    ['config:ab', null, 'liveops'],
    ['config:rank', null, 'design'],
    ['config:store', null, 'design'],
    ['config:season_calendar', null, 'progression'],
    ['config:iap', null, 'store'],
    ['config:legal', null, 'players'],
    ['config:crew', null, 'social'],
    ['config:notif', null, 'notifications'],
    ['notif:campaign:abc', null, 'notifications'],
    ['catalog:DEC-006', null, 'liveops'],
    ['auction:A-1', null, 'store'],
    ['player:4829105736', null, 'players'],
    ['inbox_notice:abc', null, 'players'],
    ['anti_cheat_flag:1', null, 'players'],
    ['ranked_activation:royal_chase', null, 'liveops'],
    ['design_change:DCR-0001', null, 'design'],
    ['ab_autostop_rule:AS-01', null, 'liveops'],
    ['staff:abc', null, 'audit'],
  ])('%s → %s', (target, route, module) => {
    expect(auditModuleOf(target, route)).toBe(module);
  });

  it('falls back to the route when the target is unknown or missing', () => {
    expect(auditModuleOf(null, '/config/admin/maintenance/emergency')).toBe(
      'liveops',
    );
    expect(auditModuleOf(null, '/config/admin/lobby/drafts')).toBe('liveops');
    expect(auditModuleOf('odd:1', '/v1/admin/killswitch')).toBe(
      'notifications',
    );
    expect(auditModuleOf(null, '/plate-auction/admin/batch')).toBe('store');
    expect(auditModuleOf(null, '/support/admin/players/:playerId/ban')).toBe(
      'players',
    );
    expect(auditModuleOf(null, '/missions/seed')).toBe('progression');
    expect(auditModuleOf(null, '/catalog/items')).toBeNull();
    expect(auditModuleOf('config:nope', null)).toBeNull();
    expect(auditModuleOf(null, null)).toBeNull();
  });

  it('old chip names are not current modules (readers re-map them)', () => {
    for (const old of ['lobby_config', 'release', 'live_ops', 'other'])
      expect(isAuditModule(old)).toBe(false);
  });
});
