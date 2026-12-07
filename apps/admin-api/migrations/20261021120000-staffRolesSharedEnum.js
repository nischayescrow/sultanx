// Moves staff roles to the enum shared with DriftGame.
// Old admin enum: ADMIN=1 LIVEOPS=2 MARKETING=3 VIEWER=4 LEAD=5
// Shared enum:    ADMIN=1 LIVE_OPS=2 DESIGN=3 MARKETING=4 VIEWER=5 LEAD=6 SUPPORT=7
// QA=8 (M26d) was added later; 8 is not moved by this migration.
// ADMIN and LIVE_OPS keep their values. Highest value moves first so no step
// lands on a value that still has to move.
const MOVES = [
  [5, 6], // LEAD
  [4, 5], // VIEWER
  [3, 4], // MARKETING
];

export const up = async (db) => {
  const users = db.collection('users');
  for (const [from, to] of MOVES) {
    await users.updateMany({ role: from }, { $set: { role: to } });
  }
};

// Only safe before any DESIGN (3) account exists: down turns 4 back into 3.
export const down = async (db) => {
  const users = db.collection('users');
  const design = await users.countDocuments({ role: 3 });
  if (design > 0) {
    throw new Error(
      `${design} DESIGN account(s) exist; change them before rolling back.`,
    );
  }
  for (const [from, to] of [...MOVES].reverse()) {
    await users.updateMany({ role: to }, { $set: { role: from } });
  }
};
