import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const assetPath =
  'C:/Users/Sanket-Win10/.cursor/projects/e-Nischay-Work-DriftGame/uploads/c__Users_Sanket-Win10_Desktop_driftgame.assetData-L1-L4479-2.json';
const outputPath = path.join(
  __dirname,
  'seed-output',
  'default-store-gameData.seed.json',
);

/** Asset types and counts from the default-assets table (195 total). */
const expectedCounts = {
  car_skin: 18,
  rim: 11,
  decal: 10,
  character: 2,
  photo: 18,
  photo_frame: 10,
  name_frame: 10,
  player_title: 46,
  emote: 5,
  car_model: 4,
  number_plate_number: 5,
  exhaust_fx: 6,
  neon_underglow: 6,
  companion: 5,
  post_match_stamp: 5,
  badge: 20,
  drift_trail: 7,
  engine_sound: 3,
  horn_sound: 4,
};

const ASSET_TYPES = Object.keys(expectedCounts);

const CREATED_AT = { $date: '2026-08-12T10:02:19.723Z' };
const UPDATED_AT = { $date: '2026-08-12T07:33:05.890Z' };

function oid(value) {
  if (value && typeof value === 'object' && value.$oid) return value.$oid;
  return String(value);
}

const assets = JSON.parse(fs.readFileSync(assetPath, 'utf8'));
const gameDataDocs = [];

for (const assetType of ASSET_TYPES) {
  const typeAssets = assets
    .filter((a) => a.assetType === assetType)
    .sort((a, b) => a.assetId - b.assetId);

  const expected = expectedCounts[assetType];
  if (typeAssets.length !== expected) {
    console.error(
      `${assetType}: expected ${expected} assets, found ${typeAssets.length}`,
    );
    process.exit(1);
  }

  for (const asset of typeAssets) {
    gameDataDocs.push({
      source: 1,
      assetRefId: { $oid: oid(asset._id) },
      quantity: 1,
      isConsumable: false,
      isTradable: false,
      expiresAt: null,
      isActive: true,
      createdAt: CREATED_AT,
      updatedAt: UPDATED_AT,
    });
  }

  console.log(`${assetType}: ${typeAssets.length} docs`);
}

if (gameDataDocs.length !== 195) {
  console.error(`Expected 195 docs, got ${gameDataDocs.length}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(gameDataDocs, null, 2) + '\n');
console.log(`\nGenerated ${gameDataDocs.length} gameData docs (source: 1)`);
console.log(`Written to ${outputPath}`);
