/**
 * BF70 · Ashish §99 (GDD Store Catalog 2026-12-18 b): the three photo packs get
 * their player texts in place of the internal notes.
 *
 * Only an `assetData` row that still has the old seed text changes, so a text
 * live ops wrote in admin stays. Store cards and the Garage read the catalog
 * file already; this row is what the lists by type, the lookups by row id and
 * admin read. Cached rows expire on their own (4 h by default).
 *
 * `up` can run twice (a second run changes nothing). `down` puts the old text
 * back where the new one is still there.
 */
const TEXTS = [
  {
    code: 'PHO-001',
    from: '6 preset desert avatar photos (game-build photos 1–6 of 16).',
    to: 'Six desert-dawn portraits for your profile.',
  },
  {
    code: 'PHO-002',
    from: '6 action-racing preset avatars (game-build photos 7–12).',
    to: 'Six trackside shots from the drift life.',
  },
  {
    code: 'PHO-003',
    from: '6 royal-styled portrait presets (game-build photos 13–16; 2 more to make).',
    to: 'Six palace portraits fit for a Sultan.',
  },
];

async function swap(db, older, newer) {
  const coll = db.collection('assetData');
  const now = new Date();
  for (const t of TEXTS) {
    await coll.updateMany(
      { 'metaData.itemCode': t.code, 'description.en': t[older] },
      { $set: { 'description.en': t[newer], updatedAt: now } },
    );
  }
}

module.exports = {
  TEXTS,
  async up(db) {
    await swap(db, 'from', 'to');
  },
  async down(db) {
    await swap(db, 'to', 'from');
  },
};
