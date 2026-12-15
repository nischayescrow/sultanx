/**
 * BF53 · QA TC-906 (UI 2 board SET-16a, Purchases topic; Customer Support
 * rule 3). The board lists four Purchases articles. The code default
 * (`HELP_CENTRE_DEFAULTS`) has the GDD title "Cancel Sultan’s VIP Circle or
 * a Vault" since M13 and now also "A rental or plate lease ended". A server
 * with a stored `help_centre` version published before that (dev: QA saw
 * "Cancel Sultan’s Circle or a Vault" and three articles) never gets either.
 *
 * On the active `help_centre` version, Purchases topic only:
 * 1. `cancel_circle_vault`: the English title becomes the board text when it
 *    does not say "VIP Circle" (Arabic stays as stored).
 * 2. `rental_lease_ended` is added when no article has that id: title only,
 *    body null, no steps (the article text is a content gap), right after
 *    `cancel_circle_vault` (else before `store_refunds`, else at the end).
 * Every other topic, article and field (Live Ops edits) stays as stored.
 *
 * Adds a new active version (copied from the active one) and retires the old
 * one. `up` can run twice (the second run changes nothing). `down` deletes
 * the version it added and re-activates the one it retired. `plan(db)` is
 * read-only (dry run). Dev on Maulik's OK; staging / production run it with
 * the BF53 code at deploy (Nischay). Restart the API afterwards (or wait 5
 * minutes) so the Redis copy `config:active:help_centre` refreshes.
 */
const CONFIG = 'config_entries';
const KEY = 'help_centre';
const TAG = 'bf53HelpCentrePurchases';
const REASON =
  'BF53 TC-906 (SET-16a board): Purchases articles "Cancel Sultan’s VIP Circle or a Vault" and "A rental or plate lease ended"';

const PURCHASES = 'purchases';
const CANCEL_ID = 'cancel_circle_vault';
const CANCEL_TITLE = 'Cancel Sultan’s VIP Circle or a Vault';
const REFUNDS_ID = 'store_refunds';
const RENTAL = {
  id: 'rental_lease_ended',
  title: { en: 'A rental or plate lease ended', ar: null },
  body: null,
  steps: [],
  store_links: false,
};

/** The Purchases articles with the board's titles, and what changed. */
function upgradeArticles(articles) {
  const changes = [];
  let next = articles.map((a) => {
    if (!a || a.id !== CANCEL_ID || !a.title) return a;
    const en = a.title.en;
    if (typeof en === 'string' && en.includes('VIP Circle')) return a;
    changes.push({
      id: CANCEL_ID,
      field: 'title.en',
      from: en,
      to: CANCEL_TITLE,
    });
    return { ...a, title: { ...a.title, en: CANCEL_TITLE } };
  });
  if (!next.some((a) => a && a.id === RENTAL.id)) {
    const after = next.findIndex((a) => a && a.id === CANCEL_ID);
    const before = next.findIndex((a) => a && a.id === REFUNDS_ID);
    const at = after >= 0 ? after + 1 : before >= 0 ? before : next.length;
    next = [...next.slice(0, at), { ...RENTAL }, ...next.slice(at)];
    changes.push({ id: RENTAL.id, field: 'added', at });
  }
  return { articles: next, changes };
}

/** Next payload and the changes, or null when nothing changes. */
function upgrade(payload) {
  const topics = payload && payload.topics;
  if (!Array.isArray(topics)) return null;
  const changes = [];
  const next = topics.map((t) => {
    if (!t || t.category !== PURCHASES || !Array.isArray(t.articles)) return t;
    const r = upgradeArticles(t.articles);
    if (!r.changes.length) return t;
    changes.push(...r.changes);
    return { ...t, articles: r.articles };
  });
  return changes.length
    ? { payload: { ...payload, topics: next }, changes }
    : null;
}

/** Read-only plan: the active version and what `up` would store. */
async function plan(db) {
  const active = await db
    .collection(CONFIG)
    .findOne({ key: KEY, status: 'active' });
  const up = active ? upgrade(active.payload) : null;
  return {
    active: active ? { version: active.version } : null,
    changes: up ? up.changes : [],
    next: up ? up.payload : null,
    activeRow: active,
  };
}

module.exports = {
  CANCEL_TITLE,
  RENTAL,
  upgrade,
  plan,

  async up(db) {
    const config = db.collection(CONFIG);
    const { activeRow: active, next } = await plan(db);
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
