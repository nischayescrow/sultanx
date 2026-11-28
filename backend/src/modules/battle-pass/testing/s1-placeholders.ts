import finalIds from '../data/bf30-s1-final-ids.json';
import { catalogItem } from '../../catalog/catalog.data';
import type {
  BattlePassPlaceholder,
  BattlePassesConfig,
} from '../../config/keys/battle-passes.schema';

/** BF30: S1 placeholder id → final item id (S1 Test Pass Tiers). */
export const S1_FINAL_IDS = finalIds as Record<string, string>;

/** Final item id → its S1 placeholder id. */
export const S1_PLACEHOLDER_OF: Record<string, string> = Object.fromEntries(
  Object.entries(S1_FINAL_IDS).map(([ph, id]) => [id, ph]),
);

/**
 * Test fixture: the config with S1 back on its placeholder ids
 * (`S1-<tier><F|P>`) and their entries, i.e. as before bf30S1FinalIds. Each
 * entry is read from the final id's catalog row: name, category (id prefix),
 * rarity and stand-in (`artFrom`, the BP1 item it recolours). Keeps the
 * placeholder rules (§81 guard, mix limits on placeholders) under test now
 * that the seed is on final ids.
 */
export function withS1Placeholders(
  cfg: BattlePassesConfig,
): BattlePassesConfig {
  const out = structuredClone(cfg);
  const s1 = out.passes.find((p) => p.id === 'S1');
  if (!s1) return out;
  const back = (code: string | null) =>
    code && S1_PLACEHOLDER_OF[code] ? S1_PLACEHOLDER_OF[code] : code;
  s1.tiers = s1.tiers.map((t) => ({
    ...t,
    free: back(t.free),
    premium: back(t.premium)!,
  }));
  const entries: Record<string, BattlePassPlaceholder> = {};
  for (const [ph, id] of Object.entries(S1_FINAL_IDS)) {
    const item = catalogItem(id);
    if (!item?.name || !item.rarity) {
      throw new Error(`withS1Placeholders: ${id} has no catalog name / rarity`);
    }
    entries[ph] = {
      name: item.name,
      category: id.slice(0, 3),
      rarity: item.rarity as BattlePassPlaceholder['rarity'],
      stand_in: item.artFrom ?? null,
    };
  }
  s1.placeholders = entries;
  return out;
}
