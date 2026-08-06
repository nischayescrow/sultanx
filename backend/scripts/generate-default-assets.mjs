/**
 * Generates 51 default assetData docs for Mongo import.
 * Run: node scripts/generate-default-assets.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const rarities = ['common', 'rare', 'epic', 'legendary', 'mythic', 'royal'];
const CREATED = '2026-08-04T10:01:19.488Z';
const UPDATED = '2026-08-04T10:04:03.294Z';
let rarityIndex = 0;
const nextRarity = () => rarities[rarityIndex++ % rarities.length];

const stamp = () => ({
  createdAt: { $date: CREATED },
  updatedAt: { $date: UPDATED },
});

/** First 4 car_model docs from production-like catalog (assetId 0..3). */
const cars = [
  { assetId: 0, en: 'Kessler GTS600', ar: 'Kessler GTS600' },
  { assetId: 1, en: 'Barron Outlaw', ar: 'بارون أوتلو' },
  { assetId: 2, en: 'Falconer SR8', ar: 'فالكونر SR8' },
  { assetId: 3, en: 'Warlord Havoc XT', ar: 'وارلورد هافوك XT' },
];

const docs = [];

// car_skin × 16: 4 skins per car for assetId 0..3 cars, skin assetId 0..15
let skinId = 0;
for (const car of cars) {
  for (let i = 0; i < 4; i++) {
    const id = skinId++;
    const en = `${car.en} Skin ${id}`;
    const ar = `${car.ar} سكن ${id}`;
    docs.push({
      assetName: { en, ar },
      assetType: 'car_skin',
      assetId: id,
      description: { en, ar },
      rarity: nextRarity(),
      metaData: { parentAssetId: car.assetId },
      isActive: true,
      ...stamp(),
    });
  }
}

function bulk(type, count, enLabel, arLabel) {
  for (let id = 0; id < count; id++) {
    const en = `${enLabel} ${id}`;
    const ar = `${arLabel} ${id}`;
    docs.push({
      assetName: { en, ar },
      assetType: type,
      assetId: id,
      description: { en, ar },
      rarity: nextRarity(),
      isActive: true,
      ...stamp(),
    });
  }
}

bulk('decal', 10, 'Default decal', 'ملصق افتراضي');
bulk('photo', 15, 'Default photo', 'صورة افتراضية');
bulk('emote', 5, 'Default emote', 'تعبير افتراضي');
bulk('number_plate_number', 5, 'Default plate number', 'رقم لوحة افتراضي');

const out = path.join(__dirname, 'default-asset-data-seed.json');
fs.writeFileSync(out, JSON.stringify(docs, null, 2));

const byType = docs.reduce((acc, d) => {
  acc[d.assetType] = (acc[d.assetType] || 0) + 1;
  return acc;
}, {});

console.log('total', docs.length);
console.log('byType', byType);
console.log('written', out);
