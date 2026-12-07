/**
 * M15 · Catalog, item master, inventory (GDD 2026-11-16).
 *
 * 1. `assetData` mirrors the item master (src/modules/catalog/data/
 *    catalog.items.json, built from the GDD by tools/m15_catalog):
 *    - a row that already has the item id gets the catalog fields
 *      (price, never-sold, source, kit / model links …);
 *    - a legacy row the GDD names (e.g. car_skin 0 "Stallion Standard" =
 *      CAR-001) is tagged with its item id; its English name becomes the GDD
 *      name (TTL-001 "Sand Racer", TTL-007 "Phantom Captain");
 *    - every other item is inserted at its fixed asset id. Kit items, new
 *      themed cars and new models are inserted inactive (no art in the build
 *      yet; live-ops activates them); everything else is active.
 *    - the shared default plate 4235 (number_plate_number 4235).
 *    A row id already used by a different item stops the migration before
 *    any write.
 * 2. `player-inventory` (existing accounts): the default plate 4235 is
 *    added where missing (source "migration", country not picked).
 *    NFR-S01 / TTL-S01 are not back-filled (decision A4); the Starter
 *    Stickers were back-filled by MF13.
 *
 * `up` can run twice (a second run changes nothing). `down` removes the rows
 * it inserted, restores the tagged rows and pulls the plates it added.
 * Dry run (read only, counts): node --env-file=.env scripts/m15-catalog-dryrun.mjs
 * Restart the API afterwards (or wait 5 minutes) so the Redis copies
 * `assetData:*` / `playerInventoryData:*` refresh.
 */
const catalog = require('../src/modules/catalog/data/catalog.items.json');

const TAG = 'm15';
const INACTIVE_SOURCES = new Set(['kit']);
const INACTIVE_NEW_TYPES = new Set(['car_skin', 'car_model']);

function catalogMeta(item, byCode) {
  const meta = { itemCode: item.code, catalogSource: item.source };
  if (item.hidden) meta.hidden = true;
  if (item.neverSold) meta.neverSold = true;
  if (item.earnedEdition) meta.earnedEdition = true;
  if (item.limited) meta.limited = true;
  if (item.priceRc !== null) meta.priceRc = item.priceRc;
  if (item.priceRg !== null) meta.priceRg = item.priceRg;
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

/** Read-only plan: what `up` would do. Throws on an id clash. */
async function plan(db) {
  const coll = db.collection('assetData');
  const byCode = new Map(catalog.items.map((i) => [i.code, i]));
  const items = catalog.items.filter((i) => i.type && i.assetId !== null);
  const steps = { update: [], tag: [], insert: [], clash: [] };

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
    if (!atId) {
      steps.insert.push({ item });
      continue;
    }
    const name = atId.assetName && atId.assetName.en;
    const legacyOk =
      item.legacy &&
      !(atId.metaData && atId.metaData.itemCode) &&
      (name === item.legacy.name || name === item.name);
    if (legacyOk) steps.tag.push({ item, row: atId });
    else
      steps.clash.push(
        `${item.code} needs ${item.type} ${item.assetId}, used by "${name}"` +
          (atId.metaData && atId.metaData.itemCode
            ? ` (${atId.metaData.itemCode})`
            : ''),
      );
  }

  const plate = catalog.defaultPlate;
  const plateRow = await coll.findOne({
    assetType: 'number_plate_number',
    assetId: plate.assetId,
  });
  if (plateRow && !(plateRow.metaData && plateRow.metaData.defaultPlate)) {
    steps.clash.push(
      `default plate needs number_plate_number ${plate.assetId}, used by "${plateRow.assetName && plateRow.assetName.en}"`,
    );
  }

  const inv = db.collection('player-inventory');
  const accounts = await inv.countDocuments({});
  const needPlate = await inv.countDocuments({
    'ownPlateNumbers.assetId': { $ne: plate.assetId },
  });

  return {
    byCode,
    steps,
    insertPlate: !plateRow,
    accounts,
    needPlate,
    counts: {
      catalogItems: items.length,
      updateCoded: steps.update.length,
      tagLegacy: steps.tag.length,
      insert: steps.insert.length,
      insertInactive: steps.insert.filter(
        ({ item }) =>
          INACTIVE_SOURCES.has(item.source) ||
          INACTIVE_NEW_TYPES.has(item.type),
      ).length,
      defaultPlateRow: plateRow ? 'exists' : 'insert',
      accounts,
      accountsGettingDefaultPlate: needPlate,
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
        `M15 catalog: asset id clashes, nothing written:\n- ${p.steps.clash.join('\n- ')}`,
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

    for (const { item, row } of p.steps.tag) {
      await coll.updateOne(
        { _id: row._id, 'metaData.itemCode': { $exists: false } },
        {
          $set: {
            ...setMeta(catalogMeta(item, p.byCode)),
            [`metaData.${TAG}Tagged`]: true,
            [`metaData.${TAG}PrevName`]:
              (row.assetName && row.assetName.en) || null,
            'assetName.en': item.name,
            updatedAt: now,
          },
        },
      );
    }

    for (const { item } of p.steps.insert) {
      const inactive =
        INACTIVE_SOURCES.has(item.source) || INACTIVE_NEW_TYPES.has(item.type);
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
            isActive: !inactive,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }

    const plate = catalog.defaultPlate;
    if (p.insertPlate) {
      await coll.updateOne(
        { assetType: 'number_plate_number', assetId: plate.assetId },
        {
          $setOnInsert: {
            assetName: { en: plate.displayNumber, ar: null },
            assetType: 'number_plate_number',
            assetId: plate.assetId,
            description: {
              en: 'Shared default plate of every new account (no code letter, not unique, never sold).',
              ar: null,
            },
            rarity: plate.rarity,
            metaData: {
              displayNumber: plate.displayNumber,
              defaultPlate: true,
              hidden: true,
              neverSold: true,
              catalogSource: 'starter',
              plateOwnershipModel: 'permanent',
              [`${TAG}Inserted`]: true,
            },
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }

    await db.collection('player-inventory').updateMany(
      { 'ownPlateNumbers.assetId': { $ne: plate.assetId } },
      {
        $push: {
          ownPlateNumbers: {
            assetId: plate.assetId,
            isNew: false,
            source: 'migration',
            acquiredAt: now,
            country: null,
          },
        },
      },
    );
  },

  async down(db) {
    const coll = db.collection('assetData');
    await coll.deleteMany({ [`metaData.${TAG}Inserted`]: true });
    const tagged = await coll
      .find({ [`metaData.${TAG}Tagged`]: true })
      .toArray();
    for (const row of tagged) {
      const unset = {};
      for (const k of Object.keys(row.metaData || {})) {
        if (k !== 'parentAssetId' && k !== 'plateTier')
          unset[`metaData.${k}`] = '';
      }
      // parentAssetId predates M15 on legacy skins: keep it.
      await coll.updateOne(
        { _id: row._id },
        {
          $unset: unset,
          $set: {
            'assetName.en': row.metaData[`${TAG}PrevName`] || row.assetName.en,
          },
        },
      );
    }
    await db.collection('player-inventory').updateMany(
      {},
      {
        $pull: {
          ownPlateNumbers: {
            assetId: catalog.defaultPlate.assetId,
            source: 'migration',
          },
        },
      },
    );
  },
};
