/**
 * BF35 · GDD 2026-12-02 (Garage System › Starter Loadout + Equip Slots,
 * Categories #3 / #4 + ID Prefixes, Store Catalog › Player Identity):
 *
 * 1. Catalog rows (`assetData`, the admin / legacy mirror of
 *    src/modules/catalog/data/catalog.items.json):
 *    - PHO-S01 Default Photo (photo 901) and PFR-S01 Default Frame
 *      (photo_frame 901): hidden Common starter items, not for sale. Updated
 *      when a row already carries the item id, else inserted at the fixed id,
 *      active (owned by every account), tagged `bf35Inserted`. A different item
 *      at that id stops the migration before any write.
 *    - NFR-001 Classic Line is retired (never sold, id never reused, owners
 *      keep it): its row's catalog flags become hidden + never sold, the old
 *      300 RC price flag goes.
 * 2. Every existing account (players and bots, `player-inventory`):
 *    - owns PHO-S01 / PFR-S01 (row `source: 'starter'`, tagged `bf35`);
 *    - an empty Photo / Photo Frame slot (null, missing or < 0) equips them.
 *      An equipped photo / frame stays as it is (the Captain's choice).
 *    New accounts get both at creation (catalog `source: 'starter'`).
 *
 * `up` can run twice (a second run changes nothing; each account update is
 * guarded against a concurrent change). `down` removes what `up` added: the
 * tagged ownership rows, the slots it equipped (back to null) and the rows it
 * inserted; NFR-001's old flags come back.
 *
 * Afterwards drop the cached inventories and store lists
 * (scripts/bf35-starter-photo-frame-clear-cache.mjs --yes) and restart the API
 * (or wait 5 minutes) so the `assetData:*` copies refresh.
 * Dry run: node --env-file=.env scripts/bf35-starter-photo-frame-dryrun.mjs
 */
const catalog = require('../src/modules/catalog/data/catalog.items.json');

const TAG = 'bf35';
const INV = 'player-inventory';
const STARTERS = ['PHO-S01', 'PFR-S01'];
const RETIRED = ['NFR-001'];
/** Inventory fields per starter item (Equip Slots: one global slot each). */
const FIELDS = {
  photo: { own: 'ownAvatars', eqp: 'eqpAvatar' },
  photo_frame: { own: 'ownAvatarFrames', eqp: 'eqpAvatarFrame' },
};

function itemOf(code) {
  const item = catalog.items.find((i) => i.code === code);
  if (
    !item ||
    !item.type ||
    item.assetId === null ||
    item.assetId === undefined
  )
    throw new Error(
      `BF35: ${code} is not in catalog.items.json (run build_catalog.py)`,
    );
  return item;
}

function catalogMeta(item) {
  const meta = { itemCode: item.code, catalogSource: item.source };
  if (item.hidden) meta.hidden = true;
  if (item.neverSold) meta.neverSold = true;
  return meta;
}

function setMeta(meta) {
  const out = {};
  for (const [k, v] of Object.entries(meta)) out[`metaData.${k}`] = v;
  return out;
}

const empty = (v) => v === null || v === undefined || !(Number(v) >= 0);

/** Read-only plan: what `up` would do. */
async function plan(db) {
  const coll = db.collection('assetData');
  const starters = STARTERS.map(itemOf);
  const retired = RETIRED.map(itemOf);
  const rows = { update: [], insert: [], clash: [], retire: [] };
  for (const item of starters) {
    const coded = await coll.findOne({ 'metaData.itemCode': item.code });
    if (coded) {
      const want = catalogMeta(item);
      const m = coded.metaData || {};
      const same =
        coded.isActive === true &&
        Object.entries(want).every(([k, v]) => m[k] === v);
      if (!same) rows.update.push({ item, row: coded });
      continue;
    }
    const atId = await coll.findOne({
      assetType: item.type,
      assetId: item.assetId,
    });
    if (!atId) rows.insert.push({ item });
    else
      rows.clash.push(
        `${item.code} needs ${item.type} ${item.assetId}, used by "${atId.assetName && atId.assetName.en}"`,
      );
  }
  for (const item of retired) {
    const row =
      (await coll.findOne({ 'metaData.itemCode': item.code })) ||
      (await coll.findOne({ assetType: item.type, assetId: item.assetId }));
    // once: a retired row keeps the flags it had before (down puts them back)
    if (row && !(row.metaData && row.metaData[`${TAG}Was`]))
      rows.retire.push({ item, row });
  }

  const photo = starters.find((i) => i.type === 'photo');
  const frame = starters.find((i) => i.type === 'photo_frame');
  const nfr = retired[0];
  const invs = await db
    .collection(INV)
    .find(
      {},
      {
        projection: {
          userId: 1,
          eqpAvatar: 1,
          eqpAvatarFrame: 1,
          eqpNameFrame: 1,
          'ownAvatars.assetId': 1,
          'ownAvatarFrames.assetId': 1,
          'ownNameFrames.assetId': 1,
        },
      },
    )
    .toArray();
  const accounts = [];
  const counts = {
    accounts: invs.length,
    grantPhoto: 0,
    grantFrame: 0,
    equipPhoto: 0,
    equipFrame: 0,
    untouched: 0,
    nfr001Owners: 0,
    nfr001Equipped: 0,
  };
  for (const inv of invs) {
    const owns = (list, id) => (list || []).some((r) => r && r.assetId === id);
    const a = {
      _id: inv._id,
      grantPhoto: !owns(inv.ownAvatars, photo.assetId),
      grantFrame: !owns(inv.ownAvatarFrames, frame.assetId),
      equipPhoto: empty(inv.eqpAvatar),
      equipFrame: empty(inv.eqpAvatarFrame),
      was: { eqpAvatar: inv.eqpAvatar, eqpAvatarFrame: inv.eqpAvatarFrame },
    };
    for (const k of ['grantPhoto', 'grantFrame', 'equipPhoto', 'equipFrame'])
      if (a[k]) counts[k]++;
    if (owns(inv.ownNameFrames, nfr.assetId)) counts.nfr001Owners++;
    if (inv.eqpNameFrame === nfr.assetId) counts.nfr001Equipped++;
    if (a.grantPhoto || a.grantFrame || a.equipPhoto || a.equipFrame)
      accounts.push(a);
    else counts.untouched++;
  }
  return {
    photo,
    frame,
    rows,
    accounts,
    counts: {
      ...counts,
      rowsUpdate: rows.update.length,
      rowsInsert: rows.insert.length,
      rowsRetire: rows.retire.length,
      clashes: rows.clash.length,
    },
  };
}

module.exports = {
  plan,

  async up(db) {
    const p = await plan(db);
    if (p.rows.clash.length) {
      throw new Error(
        `BF35 starter photo / frame: asset id clashes, nothing written:\n- ${p.rows.clash.join('\n- ')}`,
      );
    }
    const coll = db.collection('assetData');
    const now = new Date();
    for (const { item, row } of p.rows.update) {
      await coll.updateOne(
        { _id: row._id },
        {
          $set: {
            ...setMeta(catalogMeta(item)),
            isActive: true,
            updatedAt: now,
          },
        },
      );
    }
    for (const { item } of p.rows.insert) {
      await coll.updateOne(
        { assetType: item.type, assetId: item.assetId },
        {
          $setOnInsert: {
            assetName: { en: item.name, ar: null },
            assetType: item.type,
            assetId: item.assetId,
            description: { en: item.description, ar: null },
            rarity: item.rarity || 'common',
            metaData: { ...catalogMeta(item), [`${TAG}Inserted`]: true },
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }
    for (const { item, row } of p.rows.retire) {
      const m = row.metaData || {};
      await coll.updateOne(
        { _id: row._id },
        {
          $set: {
            ...setMeta({
              itemCode: item.code,
              hidden: true,
              neverSold: true,
              retired: true,
            }),
            // what down puts back
            [`metaData.${TAG}Was`]: {
              hidden: m.hidden ?? null,
              neverSold: m.neverSold ?? null,
              priceRc: m.priceRc ?? null,
              priceRg: m.priceRg ?? null,
            },
            updatedAt: now,
          },
          $unset: { 'metaData.priceRc': '', 'metaData.priceRg': '' },
        },
      );
    }

    const inv = db.collection(INV);
    const own = (assetId) => ({
      assetId,
      isNew: false,
      source: 'starter',
      acquiredAt: now,
      [TAG]: true,
    });
    for (const a of p.accounts) {
      const filter = { _id: a._id };
      const push = {};
      const set = { updatedAt: now };
      if (a.grantPhoto) {
        push[FIELDS.photo.own] = own(p.photo.assetId);
        filter[`${FIELDS.photo.own}.assetId`] = { $ne: p.photo.assetId };
      }
      if (a.grantFrame) {
        push[FIELDS.photo_frame.own] = own(p.frame.assetId);
        filter[`${FIELDS.photo_frame.own}.assetId`] = { $ne: p.frame.assetId };
      }
      if (a.equipPhoto) {
        set[FIELDS.photo.eqp] = p.photo.assetId;
        set[`${TAG}.photo`] = true;
        // unchanged since the plan (a Garage equip in between wins)
        filter[FIELDS.photo.eqp] =
          a.was.eqpAvatar === undefined ? { $exists: false } : a.was.eqpAvatar;
      }
      if (a.equipFrame) {
        set[FIELDS.photo_frame.eqp] = p.frame.assetId;
        set[`${TAG}.frame`] = true;
        filter[FIELDS.photo_frame.eqp] =
          a.was.eqpAvatarFrame === undefined
            ? { $exists: false }
            : a.was.eqpAvatarFrame;
      }
      const update = { $set: set };
      if (Object.keys(push).length) update.$push = push;
      await inv.updateOne(filter, update);
    }
  },

  async down(db) {
    const photo = itemOf('PHO-S01');
    const frame = itemOf('PFR-S01');
    const inv = db.collection(INV);
    await inv.updateMany(
      { [`${TAG}.photo`]: true, eqpAvatar: photo.assetId },
      { $set: { eqpAvatar: null } },
    );
    await inv.updateMany(
      { [`${TAG}.frame`]: true, eqpAvatarFrame: frame.assetId },
      { $set: { eqpAvatarFrame: null } },
    );
    await inv.updateMany(
      {},
      {
        $pull: {
          ownAvatars: { assetId: photo.assetId, [TAG]: true },
          ownAvatarFrames: { assetId: frame.assetId, [TAG]: true },
        },
        $unset: { [TAG]: '' },
      },
    );
    const coll = db.collection('assetData');
    await coll.deleteMany({ [`metaData.${TAG}Inserted`]: true });
    const retired = await coll
      .find({ [`metaData.${TAG}Was`]: { $exists: true } })
      .toArray();
    for (const row of retired) {
      const was = row.metaData[`${TAG}Was`] || {};
      const set = {};
      const unset = { [`metaData.${TAG}Was`]: '', 'metaData.retired': '' };
      for (const k of ['hidden', 'neverSold', 'priceRc', 'priceRg']) {
        if (was[k] === null || was[k] === undefined)
          unset[`metaData.${k}`] = '';
        else set[`metaData.${k}`] = was[k];
      }
      await coll.updateOne({ _id: row._id }, { $set: set, $unset: unset });
    }
  },
};
