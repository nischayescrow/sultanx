/**
 * MF5 follow-up · daily win streak max 3 (Mission Machine, GDD sync
 * 2026-10-26): D24-S2 (BP1) and D52-S2 (BP2) become "Achieve a 3 Win Streak
 * in Drift Duel" (target 3, was 4; Medium, 65 BPXP, 20 RC unchanged).
 * - `mission_boards`: a new active version with those two missions changed;
 *   every other value (BPXP edits included) is kept. Skipped when no daily
 *   win streak above 3 is left.
 *
 * `up` can run twice. `down` deletes the version it added and re-activates
 * the one it retired. Restart the API afterwards (or wait 5 minutes) so the
 * Redis copy `config:active:mission_boards` is refreshed.
 */
const CONFIG = 'config_entries';
const TAG = 'mf5-daily-streak';
const IDS = ['D24-S2', 'D52-S2'];

module.exports = {
  async up(db) {
    const config = db.collection(CONFIG);
    const active = await config.findOne({
      key: 'mission_boards',
      status: 'active',
    });
    if (!active) return; // The API seeds the (fixed) registry default.

    let changed = 0;
    const next = {
      ...active.payload,
      passes: active.payload.passes.map((pass) => ({
        ...pass,
        missions: pass.missions.map((m) => {
          if (!IDS.includes(m.id) || m.task_type !== 'SR6' || m.target <= 3) {
            return m;
          }
          changed += 1;
          return {
            ...m,
            target: 3,
            text: { ...m.text, en: 'Achieve a 3 Win Streak in Drift Duel' },
          };
        }),
      })),
    };
    if (changed === 0) return;

    const [latest] = await config
      .find({ key: 'mission_boards' })
      .sort({ version: -1 })
      .limit(1)
      .toArray();
    const version = latest.version + 1;
    const now = new Date();
    await config.insertOne({
      key: 'mission_boards',
      version,
      status: 'draft',
      payload: next,
      createdBy: null,
      activatedBy: null,
      activatedAt: null,
      retiredAt: null,
      reason:
        'MF5: D24-S2 / D52-S2 = 3 Win Streak (daily max streak 3, GDD 2026-10-26)',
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
      { key: 'mission_boards', version },
      { $set: { status: 'active', activatedAt: now, updatedAt: now } },
    );
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.findOne({
      key: 'mission_boards',
      migration: TAG,
    });
    if (!added) return;
    await config.deleteOne({ _id: added._id });
    if (added.status === 'active' && added.previousVersion) {
      const now = new Date();
      await config.updateOne(
        { key: 'mission_boards', version: added.previousVersion },
        { $set: { status: 'active', retiredAt: null, updatedAt: now } },
      );
    }
  },
};
