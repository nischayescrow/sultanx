import { auditModuleOf } from './audit-module';

describe('BF34b #6 audit module (ADM-39 chips)', () => {
  it.each([
    ['config:lobby', null, 'lobby_config'],
    ['config:lobby@v7', null, 'lobby_config'],
    ['config:lobby.modes', null, 'lobby_config'],
    ['config:maintenance', null, 'release'],
    ['config:prosperity@v3', null, 'prosperity'],
    ['config:notif', null, 'notifications'],
    ['notif:campaign:abc', null, 'notifications'],
    ['config:ab', null, 'experiments'],
    ['config:store', null, 'live_ops'],
    ['catalog:DEC-006', null, 'live_ops'],
    ['player:4829105736', null, 'players'],
    ['anti_cheat_flag:1', null, 'players'],
    ['ranked_activation:royal_chase', null, 'lobby_config'],
    ['config:scoring', null, 'other'],
    ['design_change:DCR-0001', null, 'other'],
    ['ab_autostop_rule:AS-01', null, 'experiments'],
  ])('%s → %s', (target, route, module) => {
    expect(auditModuleOf(target, route)).toBe(module);
  });

  it('falls back to the route when there is no target', () => {
    expect(auditModuleOf(null, '/config/admin/maintenance/emergency')).toBe(
      'release',
    );
    expect(auditModuleOf(null, '/config/admin/lobby/drafts')).toBe(
      'lobby_config',
    );
    expect(auditModuleOf(null, '/v1/admin/killswitch')).toBe('notifications');
    expect(auditModuleOf(null, '/ab/admin/autostop-rules/:ruleId')).toBe(
      'experiments',
    );
    expect(auditModuleOf(null, '/support/admin/players/:playerId/ban')).toBe(
      'players',
    );
    expect(auditModuleOf(null, '/anti-cheat/admin/flags/:flagId')).toBe(
      'players',
    );
    expect(auditModuleOf(null, '/catalog/admin/items')).toBe('live_ops');
    expect(auditModuleOf(null, '/catalog/items')).toBe('other');
    expect(auditModuleOf(null, '/qa/seed')).toBe('other');
    expect(auditModuleOf(null, null)).toBe('other');
  });
});
