/**
 * M07 push notifications (decision N2: the game backend owns sending).
 * 1. Indexes for the new notif_* collections (Mongoose autoIndex creates the
 *    same ones on start; this makes them explicit and fails early on a clash).
 * 2. Copies the admin repo's notification templates (`notification-templates`,
 *    the system being retired) into `notif_templates`, keeping NT id, variant,
 *    locale, version and copy. Status map: 0 draft, 1 review, 2 approved,
 *    3 archived. Rows already copied (same nt/variant/locale/version) are
 *    skipped. The admin collections are left as they are (retired in the
 *    admin repo, Stage A). Admin campaign history and send logs are not
 *    copied: they used audiences outside the GDD segments.
 * The `notif`, `notif_guardrails` and `calendar_windows` config keys need no
 * migration: the server seeds v1 (GDD defaults) on start.
 */
const INDEXES = [
  { coll: 'notif_device_tokens', keys: { token: 1 }, options: { name: 'token_1_unique', unique: true } },
  { coll: 'notif_device_tokens', keys: { userId: 1 }, options: { name: 'userId_1' } },
  { coll: 'notif_device_tokens', keys: { lastSeenAt: 1 }, options: { name: 'lastSeenAt_1' } },
  { coll: 'notif_profiles', keys: { userId: 1 }, options: { name: 'userId_1_unique', unique: true } },
  { coll: 'notif_profiles', keys: { tzName: 1 }, options: { name: 'tzName_1' } },
  { coll: 'notif_send_log', keys: { claimKey: 1 }, options: { name: 'claimKey_1_unique', unique: true, sparse: true } },
  { coll: 'notif_send_log', keys: { userId: 1, at: -1 }, options: { name: 'userId_1_at_-1' } },
  { coll: 'notif_send_log', keys: { userId: 1, category: 1, at: -1 }, options: { name: 'userId_1_category_1_at_-1' } },
  { coll: 'notif_send_log', keys: { campaignId: 1, outcome: 1 }, options: { name: 'campaignId_1_outcome_1' } },
  { coll: 'notif_send_log', keys: { suppressReason: 1, at: -1 }, options: { name: 'suppressReason_1_at_-1' } },
  { coll: 'notif_send_log', keys: { at: 1 }, options: { name: 'at_1_ttl_180d', expireAfterSeconds: 180 * 24 * 60 * 60 } },
  { coll: 'notif_delivery_events', keys: { sendId: 1, event: 1 }, options: { name: 'sendId_1_event_1_unique', unique: true } },
  { coll: 'notif_delivery_events', keys: { campaignId: 1, event: 1 }, options: { name: 'campaignId_1_event_1' } },
  { coll: 'notif_delivery_events', keys: { at: 1 }, options: { name: 'at_1_ttl_180d', expireAfterSeconds: 180 * 24 * 60 * 60 } },
  { coll: 'notif_templates', keys: { nt: 1, variant: 1, locale: 1, version: 1 }, options: { name: 'nt_variant_locale_version_unique', unique: true } },
  { coll: 'notif_templates', keys: { status: 1 }, options: { name: 'status_1' } },
  { coll: 'notif_campaigns', keys: { status: 1, nextRunAt: 1 }, options: { name: 'status_1_nextRunAt_1' } },
  { coll: 'notif_campaigns', keys: { createdAt: -1 }, options: { name: 'createdAt_-1' } },
  { coll: 'notif_test_devices', keys: { userId: 1 }, options: { name: 'userId_1_unique', unique: true } },
  { coll: 'notif_sched_marks', keys: { key: 1 }, options: { name: 'key_1_unique', unique: true } },
  { coll: 'notif_sched_marks', keys: { at: 1 }, options: { name: 'at_1_ttl_60d', expireAfterSeconds: 60 * 24 * 60 * 60 } },
];

const TEMPLATE_STATUS = ['draft', 'review', 'approved', 'archived'];
/** Rows this migration copies carry this marker so `down` removes only them. */
const MIGRATED_FROM = 'admin:notification-templates';

async function hasIndex(db, coll, name) {
  const exists = await db.listCollections({ name: coll }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(coll).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    for (const { coll, keys, options } of INDEXES) {
      if (!(await hasIndex(db, coll, options.name))) {
        await db.collection(coll).createIndex(keys, options);
      }
    }

    const source = db.collection('notification-templates');
    if (!(await db.listCollections({ name: 'notification-templates' }).hasNext())) {
      return;
    }
    const target = db.collection('notif_templates');
    for await (const t of source.find({})) {
      const locale = t.locale === 'ar' ? 'ar' : 'en';
      await target.updateOne(
        { nt: t.ntId, variant: t.variant, locale, version: t.version },
        {
          $setOnInsert: {
            nt: t.ntId,
            variant: t.variant,
            locale,
            version: t.version,
            title: t.title,
            body: t.body,
            cta: t.cta,
            imageUrl: t.imageUrl ?? null,
            tone: t.tone ?? null,
            status: TEMPLATE_STATUS[t.status] ?? 'draft',
            createdBy: t.createdBy ?? null,
            approvedBy: null,
            approvedAt: null,
            createdAt: t.createdAt ?? new Date(),
            updatedAt: t.updatedAt ?? new Date(),
            migratedFrom: MIGRATED_FROM,
          },
        },
        { upsert: true },
      );
    }
  },

  async down(db) {
    await db.collection('notif_templates').deleteMany({ migratedFrom: MIGRATED_FROM });
    for (const { coll, options } of INDEXES) {
      if (await hasIndex(db, coll, options.name)) {
        await db.collection(coll).dropIndex(options.name);
      }
    }
  },
};
