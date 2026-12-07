import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const gameDataPath =
  'C:/Users/Sanket-Win10/.cursor/projects/e-Nischay-Work-DriftGame/uploads/c__Users_Sanket-Win10_Desktop_driftgame.gameData_store-L1-L3900-0.json';
const assetPath =
  'C:/Users/Sanket-Win10/.cursor/projects/e-Nischay-Work-DriftGame/uploads/c__Users_Sanket-Win10_Desktop_driftgame.assetData-L1-L4479-2.json';
const outputPath = path.join(__dirname, 'seed-output', 'default-store.seed.json');

const ASSET_TYPE_ORDER = [
  'car_model',
  'car_skin',
  'rim',
  'decal',
  'character',
  'photo',
  'photo_frame',
  'name_frame',
  'player_title',
  'emote',
  'number_plate_number',
  'exhaust_fx',
  'neon_underglow',
  'companion',
  'post_match_stamp',
  'badge',
  'drift_trail',
  'engine_sound',
  'horn_sound',
];

const CREATED_AT = { $date: '2026-08-12T10:00:00.000Z' };
const UPDATED_AT = { $date: '2026-08-12T10:00:00.000Z' };

/** RC = coins, RG = premium tickets/gems */
const RARITY_PRICES = {
  common: { rcPrice: 1000, rgPrice: 10 },
  rare: { rcPrice: 2500, rgPrice: 25 },
  epic: { rcPrice: 5000, rgPrice: 50 },
  legendary: { rcPrice: 10000, rgPrice: 100 },
  royal: { rcPrice: 20000, rgPrice: 200 },
};

function oid(value) {
  if (value && typeof value === 'object' && value.$oid) return value.$oid;
  return String(value);
}

const gameData = JSON.parse(fs.readFileSync(gameDataPath, 'utf8'));
const assets = JSON.parse(fs.readFileSync(assetPath, 'utf8'));

const assetById = new Map(assets.map((a) => [oid(a._id), a]));

const enriched = gameData.map((gd) => {
  const asset = assetById.get(oid(gd.assetRefId));
  if (!asset) {
    throw new Error(`Missing assetData for assetRefId ${oid(gd.assetRefId)}`);
  }
  return { gd, asset };
});

enriched.sort((a, b) => {
  const typeOrder =
    ASSET_TYPE_ORDER.indexOf(a.asset.assetType) -
    ASSET_TYPE_ORDER.indexOf(b.asset.assetType);
  if (typeOrder !== 0) return typeOrder;
  return a.asset.assetId - b.asset.assetId;
});

const storeDocs = enriched.map(({ gd, asset }, index) => {
  const { rcPrice, rgPrice } =
    RARITY_PRICES[asset.rarity] ?? RARITY_PRICES.common;

  return {
    gameDataId: { $oid: oid(gd._id) },
    rcPrice,
    rgPrice,
    isFree: false,
    isLimited: false,
    sortOrder: index + 1,
    isActive: true,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  };
});

if (storeDocs.length !== 195) {
  throw new Error(`Expected 195 store docs, got ${storeDocs.length}`);
}

if (storeDocs.some((d) => d.isFree || d.rcPrice <= 0 || d.rgPrice <= 0)) {
  throw new Error('All items must have rcPrice > 0, rgPrice > 0, isFree: false');
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(storeDocs, null, 2) + '\n');

console.log(`Generated ${storeDocs.length} store docs`);
console.log(`Written to ${outputPath}`);
