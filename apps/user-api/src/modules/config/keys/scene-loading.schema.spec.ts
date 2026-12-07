import { CONFIG_KEY_MODULE } from '@/modules/admin-audit/audit-module';
import {
  SCENE_LOADING_DEFAULTS,
  sceneLoadingSchema,
} from './scene-loading.schema';
import { CONFIG_REGISTRY } from './registry';

describe('scene_loading config key (PLY-11, Game Modes Structure #47-49, #51; BF35)', () => {
  it('defaults are the GDD values: 1.5 s minimum, Still loading at 20 s, load failed at 45 s', () => {
    expect(SCENE_LOADING_DEFAULTS).toEqual({
      min_s: 1.5,
      still_loading_s: 20,
      load_failed_s: 45,
    });
    expect(CONFIG_REGISTRY.scene_loading.defaults).toBe(SCENE_LOADING_DEFAULTS);
    // server config values (#51): engineering, no admin editor role
    expect(CONFIG_REGISTRY.scene_loading.editors).toEqual([]);
    expect(CONFIG_KEY_MODULE.scene_loading).toBe('liveops');
    expect(sceneLoadingSchema.safeParse(SCENE_LOADING_DEFAULTS).success).toBe(
      true,
    );
  });

  it('keeps the order min < still loading < load failed and rejects extra fields', () => {
    const ok = (patch: object) =>
      sceneLoadingSchema.safeParse({ ...SCENE_LOADING_DEFAULTS, ...patch })
        .success;
    expect(ok({ min_s: 2 })).toBe(true);
    expect(ok({ still_loading_s: 1 })).toBe(false);
    expect(ok({ still_loading_s: 50 })).toBe(false); // not before load failed
    expect(ok({ load_failed_s: 20 })).toBe(false);
    expect(ok({ still_loading_s: 20.5 })).toBe(false);
    expect(ok({ bar: true })).toBe(false);
  });
});
