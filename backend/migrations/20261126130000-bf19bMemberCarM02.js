/**
 * BF19 follow-up (Ashish's BF19 answer 2; Subscriptions #21): the Ramadan
 * season (Season 2) member car is placeholder CAR-M02 + kit CAR-M02-K1…K6.
 * For databases where `bf19LaunchCalendar` already ran (dev), fills
 * `subscriptions.member_rewards` Season 2 `car_code` when it is still null.
 * A car already set stays (live-ops changed it). Same shape as BF19: a new
 * active version, the old one retired.
 *
 * It also adds the CAR-M02 rows to `assetData` (car + kit, 7 rows), because
 * `m19MemberCars` already ran on dev before CAR-M02 was in the catalog: same
 * rule as M19 (inserted at the fixed asset id, inactive until art + live-ops,
 * tagged `m19Inserted` and `bf19bInserted`; an id used by another item stops
 * the migration before any write).
 *
 * `up` can run twice; `down` removes the rows it inserted and restores
 * `previousVersion`; `plan(db)` is read-only. Restart the API afterwards (or
 * wait 5 minutes) so `config:active:subscriptions` and `assetData:*` refresh.
 */
const m19 = require('./20261125120000-m19MemberCars.js');
const CONFIG = 'config_entries';
const TAG = 'bf19bMemberCarM02';
const REASON =
  'BF19 follow-up: Ramadan season member car CAR-M02 (Subscriptions #21)';
const KEY = 'subscriptions';
const SEASON = 2;
const CAR = 'CAR-M02';
const CAR_ITEMS = /^CAR-M02(-K\d)?$/;

/** Same metadata as M19 writes for a member item. */
function catalogMeta(item, byCode) {
  const meta = { itemCode: item.code, catalogSource: item.source };
  if (item.hidden) meta.hidden = true;
  if (item.neverSold) meta.neverSold = true;
  if (item.carCode) meta.carCode = item.carCode;
  if (item.kitSlot) meta.kitSlot = item.kitSlot;
  if (item.modelCode) meta.modelCode = item.modelCode;
  if (item.placeholder) meta.placeholder = true;
  if (item.type === 'car_skin' && item.modelCode) {
    const model = byCode.get(item.modelCode);
    if (model && model.assetId !== null) meta.parentAssetId = model.assetId;
  }
  return meta;
}

function upgrade(payload) {
  const cur = Array.isArray(payload?.member_rewards)
    ? payload.member_rewards
    : null;
  if (!cur) return null;
  const next = cur.map((r) => ({ ...r }));
  let row = next.find((r) => r.season === SEASON);
  if (!row) {
    row = { season: SEASON, car_code: null, accessory_code: null };
    next.push(row);
  }
  if (row.car_code != null) return null;
  row.car_code = CAR;
  next.sort((a, b) => a.season - b.season);
  return { ...payload, member_rewards: next };
}

/** Read-only plan: the config change and the CAR-M02 asset rows to add. */
async function plan(db) {
  const active = await db
    .collection(CONFIG)
    .findOne({ key: KEY, status: 'active' });
  const assets = await m19.plan(db);
  const mine = ({ item }) => CAR_ITEMS.test(item.code);
  return {
    key: KEY,
    active,
    next: active ? upgrade(active.payload) : null,
    byCode: assets.byCode,
    insert: assets.steps.insert.filter(mine).map((s) => s.item),
    clash: assets.steps.clash.filter((c) => CAR_ITEMS.test(c.split(' ')[0])),
  };
}

module.exports = {
  upgrade,
  plan,

  async up(db) {
    const config = db.collection(CONFIG);
    const p = await plan(db);
    if (p.clash.length) {
      throw new Error(
        `bf19b CAR-M02: asset id clashes, nothing written:\n- ${p.clash.join('\n- ')}`,
      );
    }
    const assets = db.collection('assetData');
    for (const item of p.insert) {
      const now = new Date();
      await assets.updateOne(
        { assetType: item.type, assetId: item.assetId },
        {
          $setOnInsert: {
            assetName: { en: item.name, ar: null },
            assetType: item.type,
            assetId: item.assetId,
            description: { en: item.description, ar: null },
            ...(item.rarity ? { rarity: item.rarity } : {}),
            metaData: {
              ...catalogMeta(item, p.byCode),
              m19Inserted: true,
              [`${TAG}Inserted`]: true,
            },
            isActive: false,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }
    const { active, next } = p;
    if (!active || !next) return;
    const [latest] = await config
      .find({ key: KEY })
      .sort({ version: -1 })
      .limit(1)
      .toArray();
    const version = latest.version + 1;
    const now = new Date();
    await config.insertOne({
      key: KEY,
      version,
      status: 'draft',
      payload: next,
      createdBy: null,
      activatedBy: null,
      activatedAt: null,
      retiredAt: null,
      reason: REASON,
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
      { key: KEY, version },
      { $set: { status: 'active', activatedAt: now, updatedAt: now } },
    );
  },

  async down(db) {
    await db
      .collection('assetData')
      .deleteMany({ [`metaData.${TAG}Inserted`]: true });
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
