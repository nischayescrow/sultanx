/**
 * Drift Club slots keyed by room + epoch (G04 follow-up). A Fusion session
 * name can come back for a later room (new clock, new epoch); keyed by name
 * alone, the later room read the earlier room's challenge results and never
 * ranked or paid its own.
 * - club_slots: backfill `epoch` (the room clock of the record the slot ran
 *   in) on rows written before this;
 * - unique { room, slot } → unique { room, epoch, slot }.
 * Down restores the old index; it fails if two rooms already share a name
 * and slot number (then remove the later room's rows first). The `epoch`
 * field stays (older code ignores it).
 */
const COLL = 'club_slots';
const OLD = { keys: { room: 1, slot: 1 }, name: 'room_1_slot_1_unique' };
const NEW = {
  keys: { room: 1, epoch: 1, slot: 1 },
  name: 'room_1_epoch_1_slot_1_unique',
};

async function hasIndex(db, coll, name) {
  const exists = await db.listCollections({ name: coll }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(coll).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    const slots = db.collection(COLL);
    const missing = slots.find(
      { epoch: { $exists: false } },
      { projection: { room: 1, startsAt: 1 } },
    );
    for await (const row of missing) {
      // the latest record of the room that had started by the slot start
      const record = await db.collection('matches').findOne(
        {
          fusionSession: row.room,
          mode: 'drift_club',
          club: { $ne: null },
          startedAt: { $ne: null, $lte: row.startsAt },
        },
        { sort: { startedAt: -1 }, projection: { club: 1 } },
      );
      if (record?.club?.epoch) {
        await slots.updateOne(
          { _id: row._id, epoch: { $exists: false } },
          { $set: { epoch: record.club.epoch } },
        );
      }
    }
    if (await hasIndex(db, COLL, OLD.name)) {
      await slots.dropIndex(OLD.name);
    }
    if (!(await hasIndex(db, COLL, NEW.name))) {
      await slots.createIndex(NEW.keys, { name: NEW.name, unique: true });
    }
  },

  async down(db) {
    if (!(await db.listCollections({ name: COLL }).hasNext())) return;
    const slots = db.collection(COLL);
    if (!(await hasIndex(db, COLL, OLD.name))) {
      await slots.createIndex(OLD.keys, { name: OLD.name, unique: true });
    }
    if (await hasIndex(db, COLL, NEW.name)) {
      await slots.dropIndex(NEW.name);
    }
  },
};
