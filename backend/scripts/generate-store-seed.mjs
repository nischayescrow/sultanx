import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const assetPath =
  'C:/Users/Sanket-Win10/.cursor/projects/e-Nischay-Work-DriftGame/uploads/c__Users_Sanket-Win10_Desktop_driftgame.assetData-L1-L4479-1.json';
const gamePath =
  'C:/Users/Sanket-Win10/.cursor/projects/e-Nischay-Work-DriftGame/uploads/c__Users_Sanket-Win10_Desktop_driftgame.gameData-L1-L4223-0.json';
const outputPath = path.join(
  __dirname,
  'seed-output',
  'default-store.seed.json',
);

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

const DEFAULT_TYPES = Object.keys(expectedCounts);

const CREATED_AT = { $date: '2026-08-12T10:00:00.000Z' };
const UPDATED_AT = { $date: '2026-08-12T10:00:00.000Z' };

function oid(value) {
  if (value && typeof value === 'object' && value.$oid) return value.$oid;
  return String(value);
}

const RARITY_PRICES = {
  common: { rcPrice: 0, isFree: true },
  rare: { rcPrice: 500, isFree: false },
  epic: { rcPrice: 1500, isFree: false },
  legendary: { rcPrice: 3500, isFree: false },
  royal: { rcPrice: 7500, isFree: false },
};

function getPrice(rarity) {
  return RARITY_PRICES[rarity] ?? { rcPrice: 0, isFree: true };
}

const assets = JSON.parse(fs.readFileSync(assetPath, 'utf8'));
const gameData = JSON.parse(fs.readFileSync(gamePath, 'utf8'));

const filteredAssets = assets.filter((a) => DEFAULT_TYPES.includes(a.assetType));

console.log('Asset counts by type:');
let total = 0;
for (const type of DEFAULT_TYPES) {
  const count = filteredAssets.filter((a) => a.assetType === type).length;
  total += count;
  const status = count === expectedCounts[type] ? 'OK' : `MISMATCH (expected ${expectedCounts[type]})`;
  console.log(`  ${type}: ${count} ${status}`);
}
console.log(`Total: ${total}`);

const defaultGameData = gameData.filter((g) => g.source === 0);
const gameDataByAssetRef = new Map(
  defaultGameData.map((g) => [oid(g.assetRefId), g]),
);

const missingGameData = [];
const storeDocs = [];
let sortOrder = 0;

const sortedAssets = [...filteredAssets].sort((a, b) => {
  const typeOrder =
    DEFAULT_TYPES.indexOf(a.assetType) - DEFAULT_TYPES.indexOf(b.assetType);
  if (typeOrder !== 0) return typeOrder;
  return a.assetId - b.assetId;
});

for (const asset of sortedAssets) {
  const assetRef = oid(asset._id);
  const gd = gameDataByAssetRef.get(assetRef);

  if (!gd) {
    missingGameData.push({
      assetType: asset.assetType,
      assetId: asset.assetId,
      assetRef,
    });
    continue;
  }

  const { rcPrice, isFree } = getPrice(asset.rarity);
  sortOrder += 1;

  storeDocs.push({
    gameDataId: { $oid: oid(gd._id) },
    rcPrice,
    isFree,
    isLimited: false,
    sortOrder,
    isActive: true,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  });
}

console.log(`\nStore docs generated: ${storeDocs.length}`);
console.log(`Missing gameData: ${missingGameData.length}`);

if (missingGameData.length) {
  console.log('Missing entries:', JSON.stringify(missingGameData.slice(0, 10), null, 2));
  process.exit(1);
}

if (storeDocs.length !== 195) {
  console.error(`Expected 195 store docs, got ${storeDocs.length}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(storeDocs, null, 2) + '\n');
console.log(`Written to ${outputPath}`);
