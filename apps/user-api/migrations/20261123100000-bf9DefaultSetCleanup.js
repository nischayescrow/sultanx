/**
 * BF9 §39 · Default set = starter list only (dev, pre-launch).
 *
 * Garage System › Starter Loadout "Default set rule" (Ashish 2026-11-21 /
 * 2026-11-23, scope (b) + (c); Maulik §39, §44): paid catalog items are never
 * part of the default set; every car slot starts on stock, and CAR-001 comes
 * with its Common kit (CAR-001-K1 Rims 5011 + CAR-001-K2 Neon Underglow 5012,
 * kit-only items). Until now new accounts got the whole live-ops default set
 * (`gameData` source DEFAULT_SYSTEM: every car, rims 0–10, underglow 0–5,
 * exhaust 0–5, engine 0–2, horn 0–3, CHR-002, NFR-002…, PFR-…, TTL-…,
 * DEC-001…005, photos, emotes …).
 *
 * `up`, per player inventory:
 * - removes every owned row that came from the default set and is not on
 *   the starter list (`default` rows): the row's key is in the live-ops
 *   default set (or its source is `default` / `starter`), its source is
 *   default-like (missing, `default`, `starter`), and no Store order, store /
 *   reward game-data transaction, reward grant, Daily Reward item or active
 *   rental names it for this player. Anything bought or earned stays; when
 *   in doubt it stays. A car model stays while a kept car skin needs it.
 * - equipped global slots that held a removed item go back to the starter
 *   item (CHR-001, NFR-S01, TTL-S01, CAR-001) or empty (null);
 * - every account that owns CAR-001 gets K1 / K2 (source `kit`);
 * - car-configs: the row of a removed car is deleted; on the other rows a
 *   slot holding a removed item becomes null (BF9: null = stock, -1 on the
 *   wire) and removed decals come off; the CAR-001 row gets the kit as its
 *   factory kit (`defaultConfig`) and on empty rims / underglow slots.
 *   Written rows keep `slotEmptyNull: true`. No refund.
 * Every changed document is copied first to `bf9_default_set_backup` (the
 * first copy wins, so a second `up` keeps the original). `up` is idempotent:
 * a second run finds nothing to change.
 *
 * Hardened (2026-11-23 merge review):
 * - The catalog (item code → asset) must load, or `up` and the dry run stop:
 *   without it, code-only purchase / reward evidence would be ignored and
 *   those rows removed. Run from backend/ (src/ must exist).
 * - Each inventory is read just before it is planned and written with an
 *   optimistic lock (the written fields must still hold the planned-from
 *   values); a purchase, grant or equip made during the run makes the write
 *   miss, and the inventory is read and planned again. Car rows follow the
 *   final inventory plan, are locked the same way, and a delete is skipped
 *   when the player owns that car again by then. `conflicts` in the log
 *   counts the re-plans.
 *
 * `down`: puts every backed-up inventory field and car-config row back as it
 * was before `up` (deleted rows are re-inserted; fields that did not exist
 * are removed again) and drops the backup. Changes players made to those
 * fields after `up` are lost (dev only).
 *
 * Dry run (read only, counts + sample): node --env-file=.env scripts/bf9-default-set-cleanup-dryrun.mjs
 * Afterwards clear the Redis copies: node --env-file=.env scripts/bf9-default-set-clear-cache.mjs --yes
 */
const path = require('node:path');

const TAG = 'bf9DefaultSetCleanup';
const INV = 'player-inventory';
const CC = 'car-configs';
const BACKUP = 'bf9_default_set_backup';
const MARK = 'slotEmptyNull';

/** The starter list (Garage › Starter Loadout), frozen for this migration. */
const KEEP = new Set([
  'character:0', // CHR-001 Desert Rider
  'car_skin:0', // CAR-001 Stallion Standard
  'car_model:0', // MDL-001 Desert Stallion
  'rim:5011', // CAR-001-K1 Stallion Standard Rims (kit)
  'neon_underglow:5012', // CAR-001-K2 Stallion Standard Neon Underglow (kit)
  'name_frame:10', // NFR-S01 Starter Line
  'player_title:46', // TTL-S01 Starter Captain
  'number_plate_number:4235', // shared default plate
]);
const STARTER_CAR_SKIN = 0;
const STARTER_CAR_MODEL = 0;
/** Starter rows an older account may lack (source `starter`); the plate is left alone. */
const STARTER_GRANTS = [
  { own: 'ownCharacters', assetId: 0, code: 'CHR-001' },
  { own: 'ownCarSkins', assetId: STARTER_CAR_SKIN, code: 'CAR-001' },
  { own: 'ownCars', assetId: STARTER_CAR_MODEL, code: 'MDL-001' },
  { own: 'ownNameFrames', assetId: 10, code: 'NFR-S01' },
  { own: 'ownTitles', assetId: 46, code: 'TTL-S01' },
];
const KIT = [
  { own: 'ownRims', slot: 'eqpRims', assetId: 5011, code: 'CAR-001-K1' },
  {
    own: 'ownUnderglows',
    slot: 'eqpUnderglow',
    assetId: 5012,
    code: 'CAR-001-K2',
  },
];

/** Owned lists (player-inventory/inventory.fields.ts) and their equip slot. */
const FIELDS = [
  { type: 'character', own: 'ownCharacters', eqp: 'eqpCharacter', fallback: 0 },
  { type: 'photo', own: 'ownAvatars', eqp: 'eqpAvatar' },
  { type: 'photo_frame', own: 'ownAvatarFrames', eqp: 'eqpAvatarFrame' },
  { type: 'name_frame', own: 'ownNameFrames', eqp: 'eqpNameFrame', fallback: 10 },
  { type: 'player_title', own: 'ownTitles', eqp: 'eqpTitle', fallback: 46 },
  { type: 'emote', own: 'ownPlayerEmotes', slots: 'eqpPlayerEmotes' },
  { type: 'post_match_stamp', own: 'ownVictorySprays', eqp: 'eqpVictorySpray' },
  { type: 'companion', own: 'ownCompanions', eqp: 'eqpCompanion' },
  { type: 'car_model', own: 'ownCars', eqp: 'eqpCar', fallback: STARTER_CAR_MODEL },
  {
    type: 'car_skin',
    own: 'ownCarSkins',
    eqp: 'eqpGlobalSkin',
    fallback: STARTER_CAR_SKIN,
  },
  { type: 'rim', own: 'ownRims', car: 'eqpRims' },
  { type: 'decal', own: 'ownDecals', decals: true },
  { type: 'exhaust_fx', own: 'ownExhaustFx', car: 'eqpExhaustFx' },
  { type: 'neon_underglow', own: 'ownUnderglows', car: 'eqpUnderglow' },
  { type: 'number_plate_number', own: 'ownPlateNumbers', car: 'eqpPlateNumber' },
  {
    type: 'plate_decoration',
    own: 'ownPlateDecorations',
    car: 'eqpPlateDecoration',
  },
  { type: 'drift_trail', own: 'ownDriftTails', car: 'eqpDriftTail' },
  { type: 'engine_sound', own: 'ownEngineSounds', car: 'eqpEngineSound' },
  { type: 'horn_sound', own: 'ownHornSounds', car: 'eqpHornSound' },
];
const CAR_SLOTS = FIELDS.filter((f) => f.car);

/** Sources that mean "bought" (Store, kit of a bought car, plates, rentals). */
const BOUGHT_SOURCES = new Set([
  'store',
  'kit',
  'buy',
  'pack',
  'plate_shop',
  'crown_auction',
  'edition_drop',
]);
/**
 * G07 timed instances (Store rental / Test Drive): never touched by this
 * cleanup; G07 ends them when their time runs out (Maulik §46 #2).
 */
const TIMED_SOURCES = new Set(['rental', 'test_drive']);
/** Shared default plate: a removed plate on a car falls back to it (§46 #1b). */
const DEFAULT_PLATE = 4235;
/** Sources that mean "granted by the default set". */
const DEFAULT_SOURCES = new Set([undefined, null, 'default', 'starter']);
const GDS_STORE = 1;
const GDS_REWARD = 2;

const key = (type, id) => `${type}:${id}`;

const CATALOG_FILE = path.join(
  __dirname,
  '..',
  'src',
  'modules',
  'catalog',
  'data',
  'catalog.items.json',
);

/**
 * Item code → `type:assetId`. Fails loudly: without the catalog, Store orders
 * and reward grants that carry only an item code would not count as evidence
 * and those bought / earned rows would be removed. Run from the repo checkout
 * (backend/, where src/ exists), never from a dist-only deploy folder.
 */
function loadCatalog(file = CATALOG_FILE) {
  let json;
  try {
    json = require(file);
  } catch (error) {
    throw new Error(
      `${TAG}: cannot read the catalog at ${file} (${error?.message ?? error}); run from backend/ where src/ exists`,
    );
  }
  const items = Array.isArray(json) ? json : json?.items;
  const byCode = new Map();
  const byKey = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it.type || it.assetId === null || it.assetId === undefined) continue;
    byCode.set(it.code, key(it.type, it.assetId));
    byKey.set(key(it.type, it.assetId), it.code);
  }
  if (byCode.size === 0) {
    throw new Error(`${TAG}: the catalog at ${file} has no items with an asset id`);
  }
  return { byCode, byKey };
}

/** Value at a dotted path (`defaultConfig.eqpRims`). */
function getPath(doc, p) {
  return p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc);
}

/**
 * Optimistic lock: matches the document only while every field we are about
 * to write still holds the value we planned from. A player who buys, earns,
 * equips or customizes during the run makes the write miss; the caller then
 * reads the document again and plans once more, so nothing they did is lost.
 */
function unchangedFilter(id, doc, fields) {
  const filter = { _id: id };
  for (const f of fields) {
    const v = getPath(doc, f);
    filter[f] = v === undefined ? { $exists: false } : v;
  }
  return filter;
}

/** Re-plans after a concurrent change at most this many times per document. */
const MAX_ATTEMPTS = 5;

/**
 * Removes / grants / re-equips one inventory. The backup row is written first
 * (first copy wins across runs); if the guarded write misses, a backup row
 * written by this attempt is taken back so the retry stores the fresh state.
 * Returns the final plan (null when the inventory is gone).
 */
async function applyInventory(invColl, backup, inv, ctx, stats) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const p = planInventory(inv, ctx);
    if (p.removedRows.some((r) => TIMED_SOURCES.has(r.source))) {
      throw new Error(`${TAG}: refusing to remove a rental / test-drive row (${p.userId})`);
    }
    if (!p.set) return { plan: p, inv };
    const fields = Object.keys(p.set);
    const before = {};
    const missing = [];
    for (const f of fields) {
      if (inv[f] === undefined) missing.push(f);
      else before[f] = inv[f];
    }
    const b = await backup.updateOne(
      { _id: `inv:${inv._id}` },
      {
        $setOnInsert: {
          kind: 'inventory',
          userId: inv.userId,
          inventoryId: inv._id,
          before,
          missing,
          at: ctx.now,
        },
      },
      { upsert: true },
    );
    const res = await invColl.updateOne(unchangedFilter(inv._id, inv, fields), {
      $set: p.set,
    });
    if (res.matchedCount === 1) return { plan: p, inv: { ...inv, ...p.set } };

    stats.conflicts += 1;
    if (b.upsertedId) await backup.deleteOne({ _id: `inv:${inv._id}` });
    inv = await invColl.findOne({ _id: inv._id });
    if (!inv) return null;
  }
  throw new Error(`${TAG}: inventory ${inv._id} kept changing during the run; run up again`);
}

/**
 * Fixes or deletes one car-config row against the final inventory plan.
 * A delete matches only the exact row we planned from, and is skipped when
 * the player owns the car again by now (bought / rented during the run).
 */
async function applyConfig(ccColl, invColl, backup, cfg, inv, removed, ctx, stats) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    let ownsSkin = (inv.ownCarSkins ?? []).some((r) => r.assetId === cfg.skinAssetId);
    let c = planConfig(cfg, removed, ownsSkin);
    if (c?.action === 'delete') {
      ownsSkin =
        (await invColl.countDocuments({
          _id: inv._id,
          'ownCarSkins.assetId': cfg.skinAssetId,
        })) > 0;
      if (ownsSkin) c = planConfig(cfg, removed, true);
    }
    if (!c) return;
    const b = await backup.updateOne(
      { _id: `cc:${cfg._id}` },
      {
        $setOnInsert: {
          kind: 'car-config',
          action: c.action,
          userId: cfg.userId,
          before: cfg,
          at: ctx.now,
        },
      },
      { upsert: true },
    );
    const res =
      c.action === 'delete'
        ? await ccColl.deleteOne(cfg)
        : await ccColl.updateOne(unchangedFilter(cfg._id, cfg, Object.keys(c.set)), {
            $set: c.set,
          });
    const hit = c.action === 'delete' ? res.deletedCount === 1 : res.matchedCount === 1;
    if (hit) {
      if (c.action === 'delete') stats.ccDeleted += 1;
      else stats.ccUpdated += 1;
      return;
    }

    stats.conflicts += 1;
    if (b.upsertedId) await backup.deleteOne({ _id: `cc:${cfg._id}` });
    cfg = await ccColl.findOne({ _id: cfg._id });
    if (!cfg) return;
  }
  throw new Error(`${TAG}: car-config ${cfg._id} kept changing during the run; run up again`);
}

/** The live-ops default set: gameData source 0 rows + combo children (+ car models). */
async function defaultSet(db) {
  const rows = await db
    .collection('gameData')
    .find({ source: 0 }, { projection: { assetRefId: 1, comboItems: 1 } })
    .toArray();
  const ids = rows.flatMap((r) => [
    r.assetRefId,
    ...(r.comboItems ?? []).map((c) => c.assetRefId),
  ]);
  const assets = await db
    .collection('assetData')
    .find(
      { _id: { $in: ids } },
      { projection: { assetType: 1, assetId: 1, metaData: 1 } },
    )
    .toArray();
  const set = new Set();
  for (const a of assets) {
    if (a.assetType === 'combo') continue;
    set.add(key(a.assetType, a.assetId));
    const parent = a.metaData?.parentAssetId;
    if (a.assetType === 'car_skin' && parent !== undefined && parent !== null) {
      set.add(key('car_model', parent));
    }
  }
  const skinParent = new Map(
    (
      await db
        .collection('assetData')
        .find(
          { assetType: 'car_skin' },
          { projection: { assetId: 1, 'metaData.parentAssetId': 1 } },
        )
        .toArray()
    ).map((s) => [s.assetId, s.metaData?.parentAssetId ?? null]),
  );
  return { set, skinParent };
}

/** Per player: keys with Store ("bought") or reward ("earned") evidence. */
async function evidence(db, catalog) {
  const bought = new Map();
  const earned = new Map();
  const add = (map, userId, k) => {
    if (!userId || !k) return;
    const u = String(userId);
    if (!map.has(u)) map.set(u, new Set());
    map.get(u).add(k);
  };
  const itemKey = (item) => {
    if (!item) return null;
    if (item.assetType && item.assetId !== null && item.assetId !== undefined)
      return key(item.assetType, item.assetId);
    if (item.itemCode) return catalog.byCode.get(item.itemCode) ?? null;
    return null;
  };

  for (const o of await db
    .collection('store_orders')
    .find({}, { projection: { userId: 1, granted: 1, itemCode: 1 } })
    .toArray()) {
    // Any order counts (when in doubt, keep).
    for (const g of o.granted ?? []) add(bought, o.userId, itemKey(g));
    add(bought, o.userId, itemKey({ itemCode: o.itemCode }));
  }
  for (const t of await db
    .collection('game-data-transactions')
    .find(
      { source: { $in: [GDS_STORE, GDS_REWARD] } },
      { projection: { userId: 1, source: 1, assetType: 1, assetId: 1 } },
    )
    .toArray()) {
    add(
      t.source === GDS_STORE ? bought : earned,
      t.userId,
      key(t.assetType, t.assetId),
    );
  }
  for (const g of await db
    .collection('reward_grants')
    .find({}, { projection: { userId: 1, item: 1 } })
    .toArray()) {
    add(earned, g.userId, itemKey(g.item));
  }
  for (const c of await db
    .collection('daily_reward_claims')
    .find({}, { projection: { userId: 1, item: 1, rental: 1 } })
    .toArray()) {
    add(earned, c.userId, itemKey(c.item));
    add(earned, c.userId, itemKey(c.rental));
  }
  for (const r of await db
    .collection('car_rentals')
    .find(
      { status: 'active' },
      {
        projection: {
          userId: 1,
          carAssetId: 1,
          skinAssetId: 1,
          lentAssets: 1,
        },
      },
    )
    .toArray()) {
    add(bought, r.userId, key('car_skin', r.skinAssetId));
    add(bought, r.userId, key('car_model', r.carAssetId));
    for (const a of r.lentAssets ?? [])
      add(bought, r.userId, key(a.assetType, a.assetId));
  }
  return { bought, earned };
}

/**
 * Works out the changes for one inventory (pure; also used by the dry run).
 * Returns null when nothing changes.
 */
function planInventory(inv, ctx) {
  const userId = String(inv.userId);
  const bought = ctx.evidence.bought.get(userId) ?? new Set();
  const earned = ctx.evidence.earned.get(userId) ?? new Set();
  const split = {
    starter: 0,
    default: 0,
    bought: 0,
    earned: 0,
    timed: 0,
    keptUnknown: 0,
  };
  const removed = new Set();
  const removedRows = [];
  const keptUnknownRows = [];
  const keptSkins = new Set();
  const set = {};

  const classify = (f, row) => {
    const k = key(f.type, row.assetId);
    const src = row.source;
    if (TIMED_SOURCES.has(src)) return 'timed';
    if (KEEP.has(k)) return 'starter';
    if (BOUGHT_SOURCES.has(src) || bought.has(k)) return 'bought';
    if (earned.has(k)) return 'earned';
    if (!DEFAULT_SOURCES.has(src)) return 'earned';
    if (ctx.defaults.has(k) || src === 'default' || src === 'starter')
      return 'default';
    return 'keptUnknown';
  };

  // Pass 1: everything except car models (they follow the kept skins).
  for (const f of FIELDS) {
    if (f.type === 'car_model') continue;
    const rows = inv[f.own] ?? [];
    const keep = [];
    for (const row of rows) {
      const c = classify(f, row);
      split[c] += 1;
      if (c === 'default') {
        removed.add(key(f.type, row.assetId));
        removedRows.push({
          field: f.own,
          key: key(f.type, row.assetId),
          source: row.source ?? null,
        });
      } else {
        keep.push(row);
        if (f.type === 'car_skin') keptSkins.add(row.assetId);
        if (c === 'keptUnknown')
          keptUnknownRows.push({ field: f.own, key: key(f.type, row.assetId) });
      }
    }
    if (keep.length !== rows.length) set[f.own] = keep;
  }
  // Car models: removed only when default and no kept skin needs them.
  {
    const f = FIELDS.find((x) => x.type === 'car_model');
    const needed = new Set(
      [...keptSkins].map((s) => ctx.skinParent.get(s)).filter((m) => m != null),
    );
    const rows = inv[f.own] ?? [];
    const keep = [];
    for (const row of rows) {
      let c = classify(f, row);
      // The model of a kept (bought / earned) car stays with it.
      if (c === 'default' && needed.has(row.assetId)) c = 'bought';
      split[c] += 1;
      if (c === 'default') {
        removed.add(key(f.type, row.assetId));
        removedRows.push({
          field: f.own,
          key: key(f.type, row.assetId),
          source: row.source ?? null,
        });
      } else keep.push(row);
    }
    if (keep.length !== rows.length) set[f.own] = keep;
  }

  // Starter rows an older account lacks (NFR-S01 / TTL-S01 on pre-M15 accounts).
  const starterAdded = [];
  for (const g of STARTER_GRANTS) {
    const rows = set[g.own] ?? inv[g.own] ?? [];
    if (rows.some((r) => r.assetId === g.assetId)) continue;
    set[g.own] = [
      ...rows,
      { assetId: g.assetId, isNew: false, source: 'starter', acquiredAt: ctx.now },
    ].sort((a, b) => a.assetId - b.assetId);
    starterAdded.push(g.code);
  }

  // CAR-001 Common kit (K1 / K2) for every account that owns CAR-001.
  const ownsStarterCar = (set.ownCarSkins ?? inv.ownCarSkins ?? []).some(
    (r) => r.assetId === STARTER_CAR_SKIN,
  );
  const kitAdded = [];
  if (ownsStarterCar) {
    for (const k of KIT) {
      const rows = set[k.own] ?? inv[k.own] ?? [];
      if (rows.some((r) => r.assetId === k.assetId)) continue;
      set[k.own] = [...rows, { assetId: k.assetId, isNew: false, source: 'kit', acquiredAt: ctx.now }].sort(
        (a, b) => a.assetId - b.assetId,
      );
      kitAdded.push(k.code);
    }
  }

  // Equipped global slots.
  const equip = {};
  for (const f of FIELDS) {
    if (f.eqp) {
      const v = inv[f.eqp];
      const empty = v === null || v === undefined;
      // A removed item goes back to the starter item (or empty); an empty
      // always-visible slot (character, frame, title, car) gets the starter.
      if (
        (!empty && removed.has(key(f.type, v))) ||
        (empty && f.fallback !== undefined)
      ) {
        set[f.eqp] = f.fallback ?? null;
        equip[f.eqp] = (equip[f.eqp] ?? 0) + 1;
      }
    } else if (f.slots) {
      const slots = inv[f.slots];
      if (slots && typeof slots === 'object') {
        let changed = false;
        const next = Array.isArray(slots) ? [...slots] : { ...slots };
        for (const [slot, v] of Object.entries(slots)) {
          if (v !== null && v !== undefined && removed.has(key(f.type, v))) {
            next[slot] = null;
            changed = true;
          }
        }
        if (changed) {
          set[f.slots] = next;
          equip[f.slots] = (equip[f.slots] ?? 0) + 1;
        }
      }
    }
  }
  // A removed driven car: drive CAR-001 (skin and model move together).
  if (set.eqpGlobalSkin === STARTER_CAR_SKIN && inv.eqpCar !== STARTER_CAR_MODEL) {
    set.eqpCar = STARTER_CAR_MODEL;
  }

  const changed = Object.keys(set).length > 0;
  return {
    userId,
    split,
    removed,
    removedRows,
    keptUnknownRows,
    starterAdded,
    kitAdded,
    equip,
    set: changed ? set : null,
  };
}

/** Works out the changes for one car-config row (pure). */
function planConfig(cfg, removed, ownsSkinAfter) {
  if (removed.has(key('car_skin', cfg.skinAssetId)) && !ownsSkinAfter) {
    return { action: 'delete' };
  }
  const set = {};
  const slots = {};
  // A removed item on a car goes back to (§46 #1b): the car's factory kit
  // item for that slot when it is kept, the shared plate 4235 for the plate,
  // else stock (null). The factory kit itself only loses removed items.
  const fix = (base, obj, factory) => {
    if (!obj) return;
    for (const f of CAR_SLOTS) {
      const v = obj[f.car];
      if (v === null || v === undefined || !removed.has(key(f.type, v))) continue;
      let next = null;
      if (f.type === 'number_plate_number') next = DEFAULT_PLATE;
      else if (factory) {
        const k = factory[f.car];
        if (k !== null && k !== undefined && !removed.has(key(f.type, k))) next = k;
      }
      set[`${base}${f.car}`] = next;
      slots[`${base}${f.car}`] = (slots[`${base}${f.car}`] ?? 0) + 1;
    }
    const decals = obj.eqpDecals ?? [];
    const keep = decals.filter((d) => !removed.has(key('decal', d.decalAssetId)));
    if (keep.length !== decals.length) {
      set[`${base}eqpDecals`] = keep;
      slots[`${base}eqpDecals`] = decals.length - keep.length;
    }
  };
  fix('defaultConfig.', cfg.defaultConfig, null);
  fix('', cfg, cfg.defaultConfig);

  // CAR-001: the Common kit is the factory kit and fills empty kit slots.
  if (cfg.skinAssetId === STARTER_CAR_SKIN && cfg.carAssetId === STARTER_CAR_MODEL) {
    for (const k of KIT) {
      const cur = `${k.slot}` in set ? set[k.slot] : cfg[k.slot];
      if (cur === null || cur === undefined) {
        set[k.slot] = k.assetId;
        slots[`kit:${k.slot}`] = 1;
      }
      const dPath = `defaultConfig.${k.slot}`;
      const dCur = dPath in set ? set[dPath] : cfg.defaultConfig?.[k.slot];
      if (dCur !== k.assetId) {
        set[dPath] = k.assetId;
        slots[`kit:${dPath}`] = 1;
      }
    }
  }
  if (!Object.keys(set).length) return null;
  if (cfg[MARK] !== true) set[MARK] = true;
  return { action: 'update', set, slots };
}

async function context(db) {
  const catalog = loadCatalog();
  const { set: defaults, skinParent } = await defaultSet(db);
  return {
    catalog,
    defaults,
    skinParent,
    evidence: await evidence(db, catalog),
    now: new Date(),
  };
}

/** Read only: what `up` would change, with counts and a sample. */
async function plan(db, opts = {}) {
  const ctx = await context(db);
  const name = (k) => ctx.catalog.byKey.get(k) ?? k;
  const counts = {
    inventories: 0,
    inventoriesTouched: 0,
    rowsRemoved: 0,
    perItem: {},
    perField: {},
    split: {
      starter: 0,
      default: 0,
      bought: 0,
      earned: 0,
      timed: 0,
      keptUnknown: 0,
    },
    /** G07 rental / test-drive rows: seen, and removed (must stay 0). */
    timedRows: { seen: 0, removed: 0 },
    kitGranted: { 'CAR-001-K1': 0, 'CAR-001-K2': 0 },
    starterGranted: {},
    equipReset: {},
    carConfigs: { rows: 0, delete: 0, update: 0, perSlot: {} },
    odd: {
      inventoriesWithoutCar001: 0,
      inventoriesWithoutRenameCards: 0,
      inventoriesWithoutPlate4235: 0,
      sourcesSeen: {},
      keptUnknownSample: [],
      alreadyBackedUp: await db.collection(BACKUP).countDocuments(),
    },
    defaultSetKeys: ctx.defaults.size,
    evidenceUsers: {
      bought: ctx.evidence.bought.size,
      earned: ctx.evidence.earned.size,
    },
  };
  const perAccount = [];
  const sample = [];
  const invs = await db.collection(INV).find({}).toArray();
  const ccColl = db.collection(CC);
  for (const inv of invs) {
    counts.inventories += 1;
    for (const f of FIELDS)
      for (const r of inv[f.own] ?? []) {
        const s = r.source ?? '∅';
        if (TIMED_SOURCES.has(r.source)) counts.timedRows.seen += 1;
        counts.odd.sourcesSeen[s] = (counts.odd.sourcesSeen[s] ?? 0) + 1;
      }
    const p = planInventory(inv, ctx);
    for (const [k, v] of Object.entries(p.split)) counts.split[k] += v;
    if (!(inv.ownCarSkins ?? []).some((r) => r.assetId === STARTER_CAR_SKIN))
      counts.odd.inventoriesWithoutCar001 += 1;
    for (const r of p.keptUnknownRows)
      if (counts.odd.keptUnknownSample.length < 10)
        counts.odd.keptUnknownSample.push(`${p.userId} ${name(r.key)}`);
    for (const c of p.starterAdded)
      counts.starterGranted[c] = (counts.starterGranted[c] ?? 0) + 1;
    if (inv.renameCards === undefined) counts.odd.inventoriesWithoutRenameCards += 1;
    if (!(inv.ownPlateNumbers ?? []).some((r) => r.assetId === DEFAULT_PLATE))
      counts.odd.inventoriesWithoutPlate4235 += 1;
    const perCategory = {};
    for (const r of p.removedRows) {
      counts.rowsRemoved += 1;
      const n = name(r.key);
      counts.perItem[n] = (counts.perItem[n] ?? 0) + 1;
      counts.perField[r.field] = (counts.perField[r.field] ?? 0) + 1;
      perCategory[r.field] = (perCategory[r.field] ?? 0) + 1;
      if (TIMED_SOURCES.has(r.source)) counts.timedRows.removed += 1;
    }
    for (const c of p.kitAdded) counts.kitGranted[c] += 1;
    for (const [k, v] of Object.entries(p.equip))
      counts.equipReset[k] = (counts.equipReset[k] ?? 0) + v;

    const ownsAfter = new Set(
      ((p.set?.ownCarSkins ?? inv.ownCarSkins) || []).map((r) => r.assetId),
    );
    let ccTouched = 0;
    for (const cfg of await ccColl.find({ userId: inv.userId }).toArray()) {
      counts.carConfigs.rows += 1;
      const c = planConfig(cfg, p.removed, ownsAfter.has(cfg.skinAssetId));
      if (!c) continue;
      ccTouched += 1;
      counts.carConfigs[c.action] += 1;
      for (const [k, v] of Object.entries(c.slots ?? {}))
        counts.carConfigs.perSlot[k] = (counts.carConfigs.perSlot[k] ?? 0) + v;
    }
    if (p.set || ccTouched) counts.inventoriesTouched += 1;
    perAccount.push({
      userId: p.userId,
      ...p.split,
      carConfigs: ccTouched,
      removedPerCategory: perCategory,
      starterAdded: p.starterAdded,
    });
    if (sample.length < (opts.sampleAccounts ?? 3) && p.removedRows.length) {
      sample.push({
        userId: p.userId,
        remove: p.removedRows.slice(0, 15).map((r) => `${name(r.key)} (${r.source ?? '∅'})`),
        more: Math.max(0, p.removedRows.length - 15),
      });
    }
  }
  if (counts.timedRows.removed) {
    throw new Error(`${TAG}: ${counts.timedRows.removed} rental / test-drive rows would be removed`);
  }
  return { counts, perAccount, sample };
}

module.exports = {
  plan,
  planInventory,
  planConfig,
  loadCatalog,
  unchangedFilter,
  applyInventory,
  applyConfig,
  KEEP,

  /**
   * Safe to run while players are online: every write is guarded
   * (unchangedFilter) and re-planned on a concurrent change. A maintenance
   * window is still the safer choice for prod.
   */
  async up(db) {
    const ctx = await context(db);
    const backup = db.collection(BACKUP);
    const invColl = db.collection(INV);
    const ccColl = db.collection(CC);
    const done = {
      inventories: 0,
      rowsRemoved: 0,
      ccUpdated: 0,
      ccDeleted: 0,
      conflicts: 0,
    };
    // Ids only: each inventory is read fresh just before it is planned.
    const ids = await invColl.find({}, { projection: { _id: 1 } }).toArray();
    for (const { _id } of ids) {
      const inv = await invColl.findOne({ _id });
      if (!inv) continue;
      // Inventory first, so the car rows follow its final plan.
      const result = await applyInventory(invColl, backup, inv, ctx, done);
      if (!result) continue;
      const { plan: p, inv: after } = result;
      if (p.set) {
        done.inventories += 1;
        done.rowsRemoved += p.removedRows.length;
      }
      for (const cfg of await ccColl.find({ userId: inv.userId }).toArray()) {
        await applyConfig(ccColl, invColl, backup, cfg, after, p.removed, ctx, done);
      }
    }
    console.log(`${TAG} up: ${JSON.stringify(done)}`);
  },

  async down(db) {
    const backup = db.collection(BACKUP);
    const invColl = db.collection(INV);
    const ccColl = db.collection(CC);
    const done = { inventories: 0, ccRestored: 0, ccReinserted: 0 };
    for (const b of await backup.find({}).toArray()) {
      if (b.kind === 'inventory') {
        // Fields that did not exist before `up` are removed again (older
        // backups have no `missing` and stored null for them).
        const update = {};
        if (Object.keys(b.before ?? {}).length) update.$set = b.before;
        if (b.missing?.length) {
          update.$unset = Object.fromEntries(b.missing.map((f) => [f, '']));
        }
        if (Object.keys(update).length) {
          await invColl.updateOne({ _id: b.inventoryId }, update);
        }
        done.inventories += 1;
      } else if (b.kind === 'car-config') {
        if (b.action === 'delete') {
          const exists = await ccColl.countDocuments({
            userId: b.before.userId,
            carAssetId: b.before.carAssetId,
            skinAssetId: b.before.skinAssetId,
          });
          if (!exists) {
            await ccColl.insertOne(b.before);
            done.ccReinserted += 1;
          }
        } else {
          await ccColl.replaceOne({ _id: b.before._id }, b.before);
          done.ccRestored += 1;
        }
      }
      await backup.deleteOne({ _id: b._id });
    }
    console.log(`${TAG} down: ${JSON.stringify(done)}`);
  },
};
