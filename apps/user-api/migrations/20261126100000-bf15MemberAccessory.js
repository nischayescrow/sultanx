/**
 * BF15 · Subscriptions #7 / Ashish §48 item 2 (Bilkesh OK 2026-11-25): the
 * VIP month-2 member accessory placeholder RIM-M01 in `assetData`, like M19's
 * CAR-M01 (20261125120000-m19MemberCars.js).
 *
 * The item master (src/modules/catalog/data/catalog.items.json, built by
 * tools/m15_catalog/build_catalog.py) now has the member accessory series
 * (RIM-M## / EXH-M## / UGL-M##, never sold, Epic; asset id 800 + ##). Each
 * one is:
 *   - updated when a row already carries the item id;
 *   - otherwise inserted at its fixed asset id, inactive (no art in the
 *     build yet; live-ops activates it), tagged `bf15Inserted`.
 * A row id already used by a different item stops the migration before any
 * write. No player data changes.
 *
 * `up` can run twice (a second run changes nothing). `down` removes the rows
 * it inserted. Restart the API afterwards (or wait 5 minutes) so the Redis
 * copies `assetData:*` refresh.
 */
const catalog = require('../src/modules/catalog/data/catalog.items.json');

const TAG = 'bf15';
const MEMBER = /^(RIM|EXH|UGL)-M\d{2}$/;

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

function setMeta(meta) {
  const out = {};
  for (const [k, v] of Object.entries(meta)) out[`metaData.${k}`] = v;
  return out;
}

/** Read-only plan: what `up` would do. */
async function plan(db) {
  const coll = db.collection('assetData');
  const byCode = new Map(catalog.items.map((i) => [i.code, i]));
  const items = catalog.items.filter(
    (i) => MEMBER.test(i.code) && i.type && i.assetId !== null,
  );
  const steps = { update: [], insert: [], clash: [] };
  for (const item of items) {
    const coded = await coll.findOne({ 'metaData.itemCode': item.code });
    if (coded) {
      steps.update.push({ item, row: coded });
      continue;
    }
    const atId = await coll.findOne({
      assetType: item.type,
      assetId: item.assetId,
    });
    if (!atId) steps.insert.push({ item });
    else
      steps.clash.push(
        `${item.code} needs ${item.type} ${item.assetId}, used by "${atId.assetName && atId.assetName.en}"`,
      );
  }
  return {
    byCode,
    steps,
    counts: {
      memberAccessories: items.length,
      update: steps.update.length,
      insert: steps.insert.length,
      clashes: steps.clash.length,
    },
  };
}

module.exports = {
  plan,

  async up(db) {
    const p = await plan(db);
    if (p.steps.clash.length) {
      throw new Error(
        `BF15 member accessories: asset id clashes, nothing written:\n- ${p.steps.clash.join('\n- ')}`,
      );
    }
    const coll = db.collection('assetData');
    const now = new Date();
    for (const { item, row } of p.steps.update) {
      await coll.updateOne(
        { _id: row._id },
        { $set: { ...setMeta(catalogMeta(item, p.byCode)), updatedAt: now } },
      );
    }
    for (const { item } of p.steps.insert) {
      await coll.updateOne(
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
  },

  async down(db) {
    await db
      .collection('assetData')
      .deleteMany({ [`metaData.${TAG}Inserted`]: true });
  },
};
