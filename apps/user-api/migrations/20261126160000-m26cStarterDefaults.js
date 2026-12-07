/**
 * M26c · ADM-15 Item catalog › Defaults (GDD 2026-11-26, Ashish §38 / §42):
 * the blank photo / frame placeholder is `starter.default_photo` /
 * `starter.default_frame`; final art = Profile_100 (512²) and Frame_01 (236²),
 * which the client ships as the art keys `profile_100` / `frame_01`.
 *
 * - `starter`: when the active version still shows BF11's temporary art
 *   (`grey_photo` + `plain_frame`, under the BF11 names `blank_photo` /
 *   `blank_frame` or the new ones), a new active version with the final art
 *   and the GDD names is added and the old one retired. Any other choice
 *   (Live Ops picked art) is left alone. No `starter` row = nothing to do
 *   (the API seeds the new defaults on its first start).
 *
 * `up` can run twice (a second run changes nothing). `down` deletes the
 * version it added and re-activates the one it retired. Restart the API
 * afterwards (or wait 5 minutes) so the Redis copy `config:active:starter`
 * is refreshed.
 */
const CONFIG = 'config_entries';
const KEY = 'starter';
const TAG = 'm26cStarterDefaults';

const FINAL = { default_photo: 'profile_100', default_frame: 'frame_01' };

/** The new payload, or null when the active one is not BF11's temporary art. */
function upgrade(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const photo = payload.default_photo ?? payload.blank_photo;
  const frame = payload.default_frame ?? payload.blank_frame;
  if (photo !== 'grey_photo' || frame !== 'plain_frame') return null;
  return { ...FINAL };
}

module.exports = {
  upgrade,

  async up(db) {
    const config = db.collection(CONFIG);
    const active = await config.findOne({ key: KEY, status: 'active' });
    const next = upgrade(active?.payload);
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
      reason:
        'M26c: ADM-15 Defaults final art Profile_100 / Frame_01 (GDD 2026-11-26, Ashish §38 / §42)',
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
    const config = db.collection(CONFIG);
    const added = await config.findOne({ key: KEY, migration: TAG });
    if (!added) return;
    await config.deleteOne({ _id: added._id });
    if (added.status === 'active' && added.previousVersion) {
      const now = new Date();
      await config.updateOne(
        { key: KEY, version: added.previousVersion },
        { $set: { status: 'active', retiredAt: null, updatedAt: now } },
      );
    }
  },
};
