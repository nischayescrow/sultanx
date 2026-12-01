/**
 * BF34b (Maulik §98 / §99, Ashish 2026-11-30 #2 / #4 / #6):
 *
 * - NEW-10 `rank`: `soft_reset` stores `carry_pct` per peak rank instead of
 *   `xp`. The RXP is calculated as MROUND(sub-tier size × carry %, 5), kept
 *   below the sub-tier size (RA Formulas #22). The sizes are the start rank's
 *   `xpPerSubTier` on the ACTIVE `rankConfigs` ladder, the one the server
 *   resets on (Maulik §103 #1); without an active ladder, the GDD sizes
 *   (RA Formulas #16). Each stored `xp` becomes the smallest whole % that
 *   gives the same RXP back (on the GDD ladder: 750 → 75 %, 565 → 75 %,
 *   375 → 75 %, 250 → 50 %, 125 → 25 %, 0 → 0 %); an `xp` no whole % reaches
 *   gets the nearest one (`plan(db)` lists it as `inexact`).
 * - NEW-1 `prosperity`: the per-source `applies_to` list is dropped (the
 *   index always applies to all five RC sources).
 *
 * Only the ACTIVE version of each key is rewritten, as a new active version
 * (the old one is retired). Drafts and history stay as stored; the server
 * reads them through the registry's `upgradeStored` hooks (same conversion).
 *
 * Rollout: dev only on Kanak's typed yes + Maulik's OK (dry run first:
 * `plan(db)`); staging / production run it with the BF34b code at deploy
 * (Nischay). Run it after the BF34b server is out: older servers do not read
 * `carry_pct`. Restart the API afterwards (or wait 5 minutes) so the Redis
 * copies `config:active:rank` / `config:active:prosperity` refresh.
 *
 * `up` can run twice (the second run changes nothing). `down` deletes the
 * versions it added and re-activates the ones it retired.
 */
const CONFIG = 'config_entries';
const TAG = 'bf34bRankCarryPct';
const REASONS = {
  rank: 'BF34b NEW-10 (Maulik §99, Ashish #6): soft reset stores carry % per peak rank; RXP is calculated',
  prosperity:
    'BF34b NEW-1 (Maulik §98, Ashish #2): the index applies to all five RC sources; per-source applies_to dropped',
};

/** RA Formulas #16 sub-tier sizes (= rank.schema LAUNCH_SUB_TIER_SIZE): fallback only. */
const SUB_TIER_SIZE = {
  salik: 200,
  saqr: 500,
  fursan: 750,
  ameer: 1000,
  malik: 2000,
  sultan_x: 5000,
};

/** PlayerRankNo → config rank name (rankConfigs ladder rows use the number). */
const RANK_NAME_BY_NO = {
  1: 'sultan_x',
  2: 'malik',
  3: 'ameer',
  4: 'fursan',
  5: 'saqr',
  6: 'salik',
};

const mround5 = (v) => Math.floor(v / 5 + 0.5) * 5;
/** = rank.schema `softResetXp`: MROUND, kept below the sub-tier size. */
const xpOf = (pct, size) =>
  Math.min(
    mround5((size * pct) / 100),
    Math.max(0, Math.ceil(size / 5) * 5 - 5),
  );

/**
 * Sub-tier sizes from the active `rankConfigs` ladder (`source: 'ladder'`),
 * else the GDD sizes (`source: 'gdd'`). A ladder missing a rank is refused.
 */
async function ladderSizes(db) {
  const active = await db
    .collection('rankConfigs')
    .findOne({ status: 'active' }, { projection: { ladder: 1, version: 1 } });
  if (!active || !Array.isArray(active.ladder)) {
    return { source: 'gdd', version: null, sizes: { ...SUB_TIER_SIZE } };
  }
  const sizes = {};
  for (const tier of active.ladder) {
    const name = RANK_NAME_BY_NO[tier.rank];
    if (name) sizes[name] = tier.xpPerSubTier;
  }
  const missing = Object.keys(SUB_TIER_SIZE).filter(
    (name) => typeof sizes[name] !== 'number',
  );
  if (missing.length) {
    throw new Error(`active rankConfigs ladder lacks ${missing.join(', ')}`);
  }
  return { source: 'ladder', version: active.version ?? null, sizes };
}

/** Smallest whole % whose RXP equals `xp`, else the nearest. */
function carryPctFor(xp, size) {
  let best = 0;
  for (let pct = 0; pct <= 100; pct += 1) {
    const at = xpOf(pct, size);
    if (at === xp) return { pct, exact: true };
    if (Math.abs(at - xp) < Math.abs(xpOf(best, size) - xp)) best = pct;
  }
  return { pct: best, exact: false };
}

/** The rank payload with `carry_pct` rows, or null when nothing to change. */
function upgradeRank(payload, sizes = SUB_TIER_SIZE) {
  const table = payload && payload.soft_reset;
  if (!table || typeof table !== 'object') return null;
  let changed = false;
  const inexact = [];
  const soft_reset = {};
  for (const [peak, row] of Object.entries(table)) {
    if (
      row &&
      typeof row === 'object' &&
      'xp' in row &&
      !('carry_pct' in row)
    ) {
      const { xp, ...rest } = row;
      const size = sizes[rest.rank];
      const { pct, exact } = carryPctFor(xp, size);
      if (!exact)
        inexact.push({ peak, xp, carry_pct: pct, xp_after: xpOf(pct, size) });
      soft_reset[peak] = { ...rest, carry_pct: pct };
      changed = true;
    } else {
      soft_reset[peak] = row;
    }
  }
  return changed ? { payload: { ...payload, soft_reset }, inexact } : null;
}

/** The prosperity payload without `applies_to`, or null when already gone. */
function upgradeProsperity(payload) {
  if (!payload || typeof payload !== 'object' || !('applies_to' in payload)) {
    return null;
  }
  const { applies_to, ...rest } = payload;
  return { payload: rest, dropped: applies_to };
}

const UPGRADES = { rank: upgradeRank, prosperity: upgradeProsperity };

/** Read-only plan per key: the active version and what `up` would write. */
async function plan(db) {
  const out = {};
  const ladder = await ladderSizes(db);
  for (const key of Object.keys(UPGRADES)) {
    const active = await db
      .collection(CONFIG)
      .findOne({ key, status: 'active' });
    const next = active
      ? key === 'rank'
        ? upgradeRank(active.payload, ladder.sizes)
        : UPGRADES[key](active.payload)
      : null;
    out[key] = {
      active: active ? { version: active.version } : null,
      replace: !!next,
      note: !active
        ? 'no row: the server seeds the new code default on boot'
        : next
          ? 'rewritten to the BF34b shape'
          : 'already in the BF34b shape: kept',
      next: next ? next.payload : null,
      ...(key === 'rank' ? { ladder } : {}),
      ...(key === 'rank' && next ? { inexact: next.inexact } : {}),
      ...(key === 'prosperity' && next ? { dropped: next.dropped } : {}),
      activeRow: active,
    };
  }
  return out;
}

module.exports = {
  SUB_TIER_SIZE,
  ladderSizes,
  carryPctFor,
  upgradeRank,
  upgradeProsperity,
  plan,

  async up(db) {
    const config = db.collection(CONFIG);
    const plans = await plan(db);
    for (const [key, p] of Object.entries(plans)) {
      const active = p.activeRow;
      if (!active || !p.next) continue;
      const [latest] = await config
        .find({ key })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const version = latest.version + 1;
      const now = new Date();
      await config.insertOne({
        key,
        version,
        status: 'draft',
        payload: p.next,
        createdBy: null,
        activatedBy: null,
        activatedAt: null,
        retiredAt: null,
        reason: REASONS[key],
        approvedBy: null,
        approvedAt: null,
        approvalReason: null,
        migration: TAG,
        previousVersion: active.version,
        createdAt: now,
        updatedAt: now,
      });
      // At most one active version per key (unique partial index).
      await config.updateOne(
        { _id: active._id },
        { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
      );
      await config.updateOne(
        { key, version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.find({ migration: TAG }).toArray();
    for (const row of added) {
      await config.deleteOne({ _id: row._id });
      if (row.status === 'active' && row.previousVersion) {
        await config.updateOne(
          { key: row.key, version: row.previousVersion },
          {
            $set: { status: 'active', retiredAt: null, updatedAt: new Date() },
          },
        );
      }
    }
  },
};
