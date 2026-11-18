/**
 * M15 follow-up (Ashish §22 answers, 2026-11-17).
 *
 * 1. Catalog prices: `assetData` rows with an item id get the current
 *    catalog.items.json price (NFR-002, PFR-003, PHO-002, PDC-002, PDC-003 =
 *    2,000 RC / 150 RG; HRN-003 = 600 RG). Any other row whose stored price
 *    differs from the catalog is synced the same way. The old price is kept
 *    in `metaData.m15PrevPrice` for `down`.
 * 2. Default plate 4235 with no country (accounts migrated by M15 before the
 *    rule): country UAE, `countryFrom: "migration"`. The device region still
 *    replaces it on the Captain's next login (Number Plate Economy #3).
 * 3. Names / descriptions of the rows M15 inserted follow the catalog
 *    (Ashish 2026-11-18: STK-S07…S12 = Stars, Surprise, Think, Angry, Sleep,
 *    Roar; photo-pack and VIP descriptions). Old text kept in
 *    `metaData.m15PrevText`.
 * 4. Photo packs (Ashish 2026-11-18): PHO-001…003 rows get `metaData.photos`
 *    (+ `photosToMake`); build photo rows 0–15 get `metaData.packCode`.
 *
 * `up` can run twice (a second run changes nothing). `down` restores the old
 * prices and text, removes the pack fields and clears the countries it set.
 * Dry run (read only, counts): node --env-file=.env scripts/m15-followup-dryrun.mjs
 */
const catalog = require('../src/modules/catalog/data/catalog.items.json');

const PLATE = catalog.defaultPlate.assetId;
const FALLBACK = 'UAE';

const same = (a, b) => (a ?? null) === (b ?? null);

async function plan(db) {
  const rows = await db
    .collection('assetData')
    .find(
      { 'metaData.itemCode': { $exists: true } },
      {
        projection: {
          'metaData.itemCode': 1,
          'metaData.priceRc': 1,
          'metaData.priceRg': 1,
        },
      },
    )
    .toArray();
  const byCode = new Map(catalog.items.map((i) => [i.code, i]));
  const prices = [];
  for (const row of rows) {
    const item = byCode.get(row.metaData.itemCode);
    if (!item) continue;
    if (
      !same(row.metaData.priceRc, item.priceRc) ||
      !same(row.metaData.priceRg, item.priceRg)
    ) {
      prices.push({
        _id: row._id,
        code: item.code,
        from: {
          rc: row.metaData.priceRc ?? null,
          rg: row.metaData.priceRg ?? null,
        },
        to: { rc: item.priceRc, rg: item.priceRg },
      });
    }
  }
  const unsetPlates = await db.collection('player-inventory').countDocuments({
    ownPlateNumbers: { $elemMatch: { assetId: PLATE, country: null } },
  });

  // 3. Text of the rows M15 inserted.
  const inserted = await db
    .collection('assetData')
    .find(
      { 'metaData.m15Inserted': true, 'metaData.itemCode': { $exists: true } },
      { projection: { 'metaData.itemCode': 1, assetName: 1, description: 1 } },
    )
    .toArray();
  const texts = [];
  for (const row of inserted) {
    const item = byCode.get(row.metaData.itemCode);
    if (!item) continue;
    const name = row.assetName?.en ?? null;
    const desc = row.description?.en ?? null;
    if (!same(name, item.name) || !same(desc, item.description)) {
      texts.push({
        _id: row._id,
        code: item.code,
        from: { name, description: desc },
        to: { name: item.name, description: item.description },
      });
    }
  }

  // 4. Photo packs and the build photos in them.
  const packs = [];
  const photos = [];
  for (const item of catalog.items.filter((i) => i.photos)) {
    const row = await db
      .collection('assetData')
      .findOne(
        { 'metaData.itemCode': item.code },
        { projection: { 'metaData.photos': 1, 'metaData.photosToMake': 1 } },
      );
    if (
      row &&
      (JSON.stringify(row.metaData.photos ?? null) !==
        JSON.stringify(item.photos) ||
        !same(row.metaData.photosToMake, item.photosToMake ?? 0))
    ) {
      packs.push({ _id: row._id, code: item.code, item });
    }
    const untagged = await db
      .collection('assetData')
      .find(
        {
          assetType: 'photo',
          assetId: { $in: item.photos },
          'metaData.packCode': { $ne: item.code },
        },
        { projection: { assetId: 1 } },
      )
      .toArray();
    for (const p of untagged)
      photos.push({ _id: p._id, assetId: p.assetId, code: item.code });
  }

  return {
    prices,
    unsetPlates,
    texts,
    packs,
    photos,
    counts: {
      priceRows: prices.length,
      priceCodes: prices.map((p) => p.code),
      accountsWithUnsetPlateCountry: unsetPlates,
      textRows: texts.length,
      textCodes: texts.map((t) => t.code),
      packRows: packs.map((p) => p.code),
      photoRowsToTag: photos.length,
    },
  };
}

module.exports = {
  plan,

  async up(db) {
    const p = await plan(db);
    const coll = db.collection('assetData');
    const now = new Date();
    for (const row of p.prices) {
      const set = { 'metaData.m15PrevPrice': row.from, updatedAt: now };
      const unset = {};
      if (row.to.rc === null) unset['metaData.priceRc'] = '';
      else set['metaData.priceRc'] = row.to.rc;
      if (row.to.rg === null) unset['metaData.priceRg'] = '';
      else set['metaData.priceRg'] = row.to.rg;
      await coll.updateOne(
        { _id: row._id },
        Object.keys(unset).length
          ? { $set: set, $unset: unset }
          : { $set: set },
      );
    }

    await db.collection('player-inventory').updateMany(
      { ownPlateNumbers: { $elemMatch: { assetId: PLATE, country: null } } },
      {
        $set: {
          'ownPlateNumbers.$[p].country': FALLBACK,
          'ownPlateNumbers.$[p].countryFrom': 'migration',
        },
      },
      { arrayFilters: [{ 'p.assetId': PLATE, 'p.country': null }] },
    );

    for (const row of p.texts) {
      await coll.updateOne(
        { _id: row._id },
        {
          $set: {
            'assetName.en': row.to.name,
            'description.en': row.to.description,
            // Only the first run keeps the old text (a second run changes nothing).
            'metaData.m15PrevText': row.from,
            updatedAt: now,
          },
        },
      );
    }
    for (const pack of p.packs) {
      await coll.updateOne(
        { _id: pack._id },
        {
          $set: {
            'metaData.photos': pack.item.photos,
            'metaData.photosToMake': pack.item.photosToMake ?? 0,
            updatedAt: now,
          },
        },
      );
    }
    for (const photo of p.photos) {
      await coll.updateOne(
        { _id: photo._id },
        {
          $set: {
            'metaData.packCode': photo.code,
            'metaData.m15PackTagged': true,
            updatedAt: now,
          },
        },
      );
    }
  },

  async down(db) {
    const coll = db.collection('assetData');
    const texts = await coll
      .find({ 'metaData.m15PrevText': { $exists: true } })
      .toArray();
    for (const row of texts) {
      const prev = row.metaData.m15PrevText;
      await coll.updateOne(
        { _id: row._id },
        {
          $set: {
            'assetName.en': prev.name,
            'description.en': prev.description,
          },
          $unset: { 'metaData.m15PrevText': '' },
        },
      );
    }
    await coll.updateMany(
      { 'metaData.m15PackTagged': true },
      { $unset: { 'metaData.packCode': '', 'metaData.m15PackTagged': '' } },
    );
    await coll.updateMany(
      {
        'metaData.itemCode': {
          $in: catalog.items.filter((i) => i.photos).map((i) => i.code),
        },
      },
      { $unset: { 'metaData.photos': '', 'metaData.photosToMake': '' } },
    );
    const rows = await coll
      .find({ 'metaData.m15PrevPrice': { $exists: true } })
      .toArray();
    for (const row of rows) {
      const prev = row.metaData.m15PrevPrice;
      const set = {};
      const unset = { 'metaData.m15PrevPrice': '' };
      if (prev.rc === null) unset['metaData.priceRc'] = '';
      else set['metaData.priceRc'] = prev.rc;
      if (prev.rg === null) unset['metaData.priceRg'] = '';
      else set['metaData.priceRg'] = prev.rg;
      await coll.updateOne(
        { _id: row._id },
        Object.keys(set).length
          ? { $set: set, $unset: unset }
          : { $unset: unset },
      );
    }
    await db.collection('player-inventory').updateMany(
      {
        ownPlateNumbers: {
          $elemMatch: { assetId: PLATE, countryFrom: 'migration' },
        },
      },
      {
        $set: { 'ownPlateNumbers.$[p].country': null },
        $unset: { 'ownPlateNumbers.$[p].countryFrom': '' },
      },
      { arrayFilters: [{ 'p.assetId': PLATE, 'p.countryFrom': 'migration' }] },
    );
  },
};
