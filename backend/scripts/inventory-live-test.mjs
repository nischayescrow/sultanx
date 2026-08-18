/**
 * Live inventory API test for guest auth_id=testClient1.
 * Verifies GET/PATCH, Mongo writes, Redis invalidation, and cache vs miss latency.
 * Usage: node --env-file=.env scripts/inventory-live-test.mjs
 */
import { MongoClient, ObjectId } from 'mongodb';
import Redis from 'ioredis';

const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');
const AUTH_ID = process.env.INV_TEST_AUTH_ID || 'testClient1';
const BENCH_N = Number(process.env.INV_TEST_BENCH_N || 20);

const GLOBAL_FIELDS = [
  { dto: 'equipped_character', own: 'owned_character', db: 'eqpCharacter' },
  { dto: 'equipped_avatar', own: 'owned_avatars', db: 'eqpAvatar' },
  { dto: 'equipped_avatarFrame', own: 'owned_avatarFrame', db: 'eqpAvatarFrame' },
  { dto: 'equipped_nameFrame', own: 'owned_nameFrame', db: 'eqpNameFrame' },
  { dto: 'equipped_title', own: 'owned_titles', db: 'eqpTitle' },
  { dto: 'equipped_playerEmotes', own: 'owned_playerEmotes', db: 'eqpPlayerEmotes', slots: true },
  { dto: 'equipped_victorySpray', own: 'owned_victorySprays', db: 'eqpVictorySpray' },
  { dto: 'equipped_companion', own: 'owned_companions', db: 'eqpCompanion' },
  { dto: 'equipped_car', own: 'owned_cars', db: 'eqpCar' },
  { dto: 'equipped_globalSkin', own: 'owned_carSkins', db: 'eqpGlobalSkin' },
];

const CAR_SLOTS = [
  { dto: 'eqpRims', own: 'owned_rims' },
  { dto: 'eqpExhaustFx', own: 'owned_exhaustFx' },
  { dto: 'eqpUnderglow', own: 'owned_underglows' },
  { dto: 'eqpPlateNumber', own: 'owned_plateNumbers' },
  { dto: 'eqpEngineSound', own: 'owned_engineSounds' },
  { dto: 'eqpHornSound', own: 'owned_hornSounds' },
  { dto: 'eqpDecals', own: 'owned_decals', multi: true },
];

const THEME_LOADOUT_KEYS = [
  'eqpDecals',
  'eqpRims',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
];

const results = [];
const record = (step, pass, detail = '') => {
  results.push({ step, pass, detail: String(detail) });
  const mark = pass === null ? 'SKIP' : pass ? 'PASS' : 'FAIL';
  if (pass === false) {
    console.log(`  FAIL  ${step}  ${detail}`);
  }
  return pass;
};

const idsOf = (list) =>
  (Array.isArray(list) ? list : []).map((item) => item.assetId);

const alt = (ids, current, salt = 0) => {
  if (!ids.length) return null;
  const others = ids.filter((id) => id !== current);
  const pool = others.length ? others : ids;
  return pool[Math.abs(salt) % pool.length];
};

const clone = (value) => JSON.parse(JSON.stringify(value));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const stats = (arr) => {
  if (!arr.length) return { n: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const avg = s.reduce((sum, n) => sum + n, 0) / s.length;
  const at = (q) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  return {
    n: s.length,
    min: s[0],
    p50: at(0.5),
    p95: at(0.95),
    max: s[s.length - 1],
    avg: Math.round(avg * 10) / 10,
  };
};

const fmtStats = (s) =>
  s.n
    ? `n=${s.n} min=${s.min}ms p50=${s.p50}ms avg=${s.avg}ms p95=${s.p95}ms max=${s.max}ms`
    : 'n=0';

async function req(path, { method = 'GET', token, body } = {}, retries = 3) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let last = { status: 0, body: null, ms: 0, err: 'not attempted' };
  for (let attempt = 0; attempt < retries; attempt++) {
    const start = performance.now();
    try {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let parsed = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {}
      last = {
        status: res.status,
        body: parsed,
        ms: Math.round(performance.now() - start),
        err: '',
      };
      if (res.status !== 0) return last;
    } catch (e) {
      last = {
        status: 0,
        body: null,
        ms: Math.round(performance.now() - start),
        err: e.message,
      };
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  return last;
}

function subsets(items, size) {
  const out = [];
  const walk = (start, chosen) => {
    if (chosen.length === size) {
      out.push([...chosen]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      chosen.push(items[i]);
      walk(i + 1, chosen);
      chosen.pop();
    }
  };
  walk(0, []);
  return out;
}

function emoteMap(current, owned, salt) {
  const next = { ...(current || {}) };
  const slot = String((salt % 5) + 1);
  next[slot] = alt(owned, next[slot], salt);
  return next;
}

function decalValue(ownedIds, salt) {
  const id = alt(ownedIds, undefined, salt);
  if (id === null) return [];
  return [{ decalAssetId: id, location: 1, radius: 0.5, angle: 10 }];
}

async function main() {
  console.log(`Inventory live test against ${BASE} as guest ${AUTH_ID}\n`);

  const mongo = new MongoClient(process.env.MONGODB_URI);
  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    username: process.env.REDIS_USERNAME,
    password: process.env.REDIS_PASSWORD,
    keyPrefix: 'driftgame:',
    lazyConnect: true,
  });

  await mongo.connect();
  await redis.connect();
  const db = mongo.db();

  const redisGet = (key) => redis.get(key);
  const redisExists = async (key) => (await redis.exists(key)) === 1;
  const delPattern = async (pattern) => {
    const prefix = 'driftgame:';
    const stream = redis.scanStream({ match: prefix + pattern, count: 100 });
    for await (const keys of stream) {
      if (!keys.length) continue;
      const clean = keys.map((key) =>
        key.startsWith(prefix) ? key.slice(prefix.length) : key,
      );
      await redis.del(...clean);
    }
  };

  // ---------- auth ----------
  const login = await req('/auth/login/guest', {
    method: 'POST',
    body: { auth_id: AUTH_ID },
  });
  record('POST /auth/login/guest', login.status === 200, `status ${login.status}`);
  if (login.status !== 200 || !login.body?.access_token) {
    throw new Error(`Guest login failed: ${JSON.stringify(login.body)}`);
  }
  const token = login.body.access_token;
  const jwt = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  const userId = jwt.user_id;
  const userOid = new ObjectId(userId);
  console.log(`userId=${userId}`);

  const unauthGet = await req('/inventory/user');
  record(
    'GET /inventory/user without token',
    unauthGet.status === 401,
    `status ${unauthGet.status}`,
  );
  const unauthPatch = await req('/inventory/user/update', {
    method: 'PATCH',
    body: {},
  });
  record(
    'PATCH /inventory/user/update without token',
    unauthPatch.status === 401,
    `status ${unauthPatch.status}`,
  );
  const unauthSeedEquip = await req('/inventory/seedEquipe');
  record(
    'GET /inventory/seedEquipe without token',
    unauthSeedEquip.status === 401,
    `status ${unauthSeedEquip.status}`,
  );
  record(
    'GET /inventory/seed',
    null,
    'skipped: public route mutates every user inventory',
  );
  record(
    'GET /inventory/seedEquipe (authenticated)',
    null,
    'skipped: randomly re-equips every user',
  );

  const garage = await req('/inventory/user', { token });
  record(
    'GET /inventory/user',
    garage.status === 200 && garage.body?.data?.owned_cars,
    `status ${garage.status} ${garage.ms}ms`,
  );
  const data = garage.body.data;
  const owned = {
    character: idsOf(data.owned_character),
    avatar: idsOf(data.owned_avatars),
    avatarFrame: idsOf(data.owned_avatarFrame),
    nameFrame: idsOf(data.owned_nameFrame),
    title: idsOf(data.owned_titles),
    emote: idsOf(data.owned_playerEmotes),
    spray: idsOf(data.owned_victorySprays),
    companion: idsOf(data.owned_companions),
    car: idsOf(data.owned_cars),
    skin: idsOf(data.owned_carSkins),
    rim: idsOf(data.owned_rims),
    decal: idsOf(data.owned_decals),
    exhaust: idsOf(data.owned_exhaustFx),
    glow: idsOf(data.owned_underglows),
    plate: idsOf(data.owned_plateNumbers),
    engine: idsOf(data.owned_engineSounds),
    horn: idsOf(data.owned_hornSounds),
  };

  const skins = await db
    .collection('assetData')
    .find(
      { assetType: 'car_skin' },
      { projection: { assetId: 1, 'metaData.parentAssetId': 1 } },
    )
    .toArray();
  const parentBySkin = new Map(
    skins.map((s) => [s.assetId, s.metaData?.parentAssetId]),
  );
  const skinsByCar = new Map();
  for (const skin of skins) {
    const parent = skin.metaData?.parentAssetId;
    if (!owned.skin.includes(skin.assetId) || !owned.car.includes(parent)) continue;
    if (!skinsByCar.has(parent)) skinsByCar.set(parent, []);
    skinsByCar.get(parent).push(skin.assetId);
  }

  const invCol = db.collection('player-inventory');
  const cfgCol = db.collection('car-configs');
  const readInv = () => invCol.findOne({ userId: userOid });
  const readCfgs = () => cfgCol.find({ userId: userOid }).toArray();

  let invDoc = await readInv();
  let cfgDocs = await readCfgs();
  const baselineInv = clone({
    eqpCharacter: invDoc.eqpCharacter,
    eqpAvatar: invDoc.eqpAvatar,
    eqpAvatarFrame: invDoc.eqpAvatarFrame,
    eqpNameFrame: invDoc.eqpNameFrame,
    eqpTitle: invDoc.eqpTitle,
    eqpPlayerEmotes: invDoc.eqpPlayerEmotes,
    eqpVictorySpray: invDoc.eqpVictorySpray,
    eqpCompanion: invDoc.eqpCompanion,
    eqpCar: invDoc.eqpCar,
    eqpGlobalSkin: invDoc.eqpGlobalSkin,
  });
  const baselineCfgs = cfgDocs.map((c) => ({
    carAssetId: c.carAssetId,
    skinAssetId: c.skinAssetId,
    eqpDecals: c.eqpDecals || [],
    eqpRims: c.eqpRims,
    eqpExhaustFx: c.eqpExhaustFx,
    eqpUnderglow: c.eqpUnderglow,
    eqpPlateNumber: c.eqpPlateNumber,
    eqpDriftTail: c.eqpDriftTail,
    eqpEngineSound: c.eqpEngineSound,
    eqpHornSound: c.eqpHornSound,
  }));

  const invId = String(invDoc._id);
  const derivedKey = `playerInventoryData:user:${userId}:lang:en`;
  const mongoKey = `playerInventoryData:user:mongo:${userId}`;
  const idKey = `playerInventoryData:${invId}`;
  const carUserKey = `carConfigData:user:${userId}`;

  const currentCfg = (carAssetId, skinAssetId, list = cfgDocs) =>
    list.find((c) => c.carAssetId === carAssetId && c.skinAssetId === skinAssetId);

  const pickSkinForCar = (car, currentSkin, salt) => {
    const list = skinsByCar.get(car) || [];
    return alt(list, currentSkin, salt);
  };

  const buildPayload = (fieldNames, salt, extraCar = null) => {
    const set = new Set(fieldNames);
    const payload = {};
    let car = invDoc.eqpCar;
    let skin = invDoc.eqpGlobalSkin;

    if (set.has('equipped_car')) {
      car = alt(owned.car, invDoc.eqpCar, salt);
      payload.equipped_car = car;
    }
    if (set.has('equipped_globalSkin')) {
      skin = pickSkinForCar(car, invDoc.eqpGlobalSkin, salt + 1);
      if (skin === null) return null;
      payload.equipped_globalSkin = skin;
    }
    if (set.has('equipped_character')) {
      payload.equipped_character = alt(owned.character, invDoc.eqpCharacter, salt);
    }
    if (set.has('equipped_avatar')) {
      payload.equipped_avatar = alt(owned.avatar, invDoc.eqpAvatar, salt);
    }
    if (set.has('equipped_avatarFrame')) {
      payload.equipped_avatarFrame = alt(
        owned.avatarFrame,
        invDoc.eqpAvatarFrame,
        salt,
      );
    }
    if (set.has('equipped_nameFrame')) {
      payload.equipped_nameFrame = alt(owned.nameFrame, invDoc.eqpNameFrame, salt);
    }
    if (set.has('equipped_title')) {
      payload.equipped_title = alt(owned.title, invDoc.eqpTitle, salt);
    }
    if (set.has('equipped_playerEmotes')) {
      payload.equipped_playerEmotes = emoteMap(
        invDoc.eqpPlayerEmotes,
        owned.emote,
        salt,
      );
    }
    if (set.has('equipped_victorySpray')) {
      payload.equipped_victorySpray = alt(owned.spray, invDoc.eqpVictorySpray, salt);
    }
    if (set.has('equipped_companion')) {
      payload.equipped_companion = alt(owned.companion, invDoc.eqpCompanion, salt);
    }
    if (set.has('car_configs')) {
      const cfg = extraCar
        ? { ...extraCar }
        : { carAssetId: car, eqpRims: alt(owned.rim, 0, salt) };
      const targetCar = cfg.carAssetId ?? car;
      const currentSkinParent = parentBySkin.get(
        payload.equipped_globalSkin ?? invDoc.eqpGlobalSkin,
      );
      // Switching car without a theme for that car is rejected: loadout
      // validation still uses eqpGlobalSkin from the previous car.
      if (cfg.eqpCarSkins === undefined && currentSkinParent !== targetCar) {
        cfg.eqpCarSkins = pickSkinForCar(targetCar, invDoc.eqpGlobalSkin, salt);
      }
      if (set.has('equipped_globalSkin') && cfg.eqpCarSkins === undefined) {
        cfg.eqpCarSkins = skin;
      }
      payload.car_configs = [cfg];
    }
    return payload;
  };

  const expectedAfter = (payload, beforeInv, beforeCfgs) => {
    const nextInv = clone({
      eqpCharacter: beforeInv.eqpCharacter,
      eqpAvatar: beforeInv.eqpAvatar,
      eqpAvatarFrame: beforeInv.eqpAvatarFrame,
      eqpNameFrame: beforeInv.eqpNameFrame,
      eqpTitle: beforeInv.eqpTitle,
      eqpPlayerEmotes: beforeInv.eqpPlayerEmotes,
      eqpVictorySpray: beforeInv.eqpVictorySpray,
      eqpCompanion: beforeInv.eqpCompanion,
      eqpCar: beforeInv.eqpCar,
      eqpGlobalSkin: beforeInv.eqpGlobalSkin,
    });
    const carUpdates = [];
    const { car_configs, equipped_globalSkin, ...equipDto } = payload;
    const upsert = (carAssetId, loadout) => {
      const existing = carUpdates.find(
        (u) =>
          u.carAssetId === carAssetId && u.loadout.eqpCarSkins === loadout.eqpCarSkins,
      );
      if (existing) Object.assign(existing.loadout, loadout);
      else carUpdates.push({ carAssetId, loadout: { ...loadout } });
    };

    for (const [key, value] of Object.entries(equipDto)) {
      if (value === undefined || value === null) continue;
      const field = GLOBAL_FIELDS.find((f) => f.dto === key);
      if (!field) continue;
      if (field.slots) nextInv[field.db] = { ...nextInv[field.db], ...value };
      else nextInv[field.db] = value;
    }

    if (equipped_globalSkin !== undefined && equipped_globalSkin !== null) {
      nextInv.eqpGlobalSkin = equipped_globalSkin;
      const activeCar = nextInv.eqpCar;
      if (activeCar !== undefined && activeCar !== null) {
        upsert(activeCar, { eqpCarSkins: equipped_globalSkin });
      }
    }

    const nextCfgs = clone(
      beforeCfgs.map((c) => ({
        carAssetId: c.carAssetId,
        skinAssetId: c.skinAssetId,
        eqpDecals: c.eqpDecals || [],
        eqpRims: c.eqpRims,
        eqpExhaustFx: c.eqpExhaustFx,
        eqpUnderglow: c.eqpUnderglow,
        eqpPlateNumber: c.eqpPlateNumber,
        eqpDriftTail: c.eqpDriftTail,
        eqpEngineSound: c.eqpEngineSound,
        eqpHornSound: c.eqpHornSound,
      })),
    );

    if (Array.isArray(car_configs)) {
      for (const item of car_configs) {
        let carAssetId;
        if (item.carAssetId !== undefined && item.carAssetId !== null) {
          carAssetId = item.carAssetId;
        } else if (item.eqpCarSkins !== undefined && item.eqpCarSkins !== null) {
          carAssetId = parentBySkin.get(item.eqpCarSkins);
        } else {
          carAssetId = beforeInv.eqpCar;
        }
        const loadout = {};
        for (const key of ['eqpDecals', 'eqpRims', 'eqpCarSkins', 'eqpExhaustFx', 'eqpUnderglow', 'eqpPlateNumber', 'eqpDriftTail', 'eqpEngineSound', 'eqpHornSound']) {
          if (item[key] !== undefined) loadout[key] = item[key];
        }
        if (Object.keys(loadout).length) upsert(carAssetId, loadout);
        if (item.eqpCarSkins !== undefined && item.eqpCarSkins !== null) {
          nextInv.eqpCar = parentBySkin.get(item.eqpCarSkins);
          nextInv.eqpGlobalSkin = item.eqpCarSkins;
        }
      }
    }

    const inventoryWritten = JSON.stringify(nextInv) !== JSON.stringify({
      eqpCharacter: beforeInv.eqpCharacter,
      eqpAvatar: beforeInv.eqpAvatar,
      eqpAvatarFrame: beforeInv.eqpAvatarFrame,
      eqpNameFrame: beforeInv.eqpNameFrame,
      eqpTitle: beforeInv.eqpTitle,
      eqpPlayerEmotes: beforeInv.eqpPlayerEmotes,
      eqpVictorySpray: beforeInv.eqpVictorySpray,
      eqpCompanion: beforeInv.eqpCompanion,
      eqpCar: beforeInv.eqpCar,
      eqpGlobalSkin: beforeInv.eqpGlobalSkin,
    });

    for (const { carAssetId, loadout } of carUpdates) {
      const skinAssetId = loadout.eqpCarSkins ?? nextInv.eqpGlobalSkin;
      let cfg = nextCfgs.find(
        (c) => c.carAssetId === carAssetId && c.skinAssetId === skinAssetId,
      );
      if (!cfg) {
        cfg = {
          carAssetId,
          skinAssetId,
          eqpDecals: [],
          eqpRims: 0,
          eqpExhaustFx: 0,
          eqpUnderglow: 0,
          eqpPlateNumber: 0,
          eqpDriftTail: 0,
          eqpEngineSound: 0,
          eqpHornSound: 0,
        };
        nextCfgs.push(cfg);
      }
      const slotPatch = {};
      for (const key of THEME_LOADOUT_KEYS) {
        if (loadout[key] !== undefined) slotPatch[key] = loadout[key];
      }
      Object.assign(cfg, slotPatch);
    }

    return { nextInv, nextCfgs, carUpdates, inventoryWritten };
  };

  const eqpSnapshot = (doc) => ({
    eqpCharacter: doc.eqpCharacter,
    eqpAvatar: doc.eqpAvatar,
    eqpAvatarFrame: doc.eqpAvatarFrame,
    eqpNameFrame: doc.eqpNameFrame,
    eqpTitle: doc.eqpTitle,
    eqpPlayerEmotes: {
      1: doc.eqpPlayerEmotes?.['1'] ?? doc.eqpPlayerEmotes?.[1] ?? null,
      2: doc.eqpPlayerEmotes?.['2'] ?? doc.eqpPlayerEmotes?.[2] ?? null,
      3: doc.eqpPlayerEmotes?.['3'] ?? doc.eqpPlayerEmotes?.[3] ?? null,
      4: doc.eqpPlayerEmotes?.['4'] ?? doc.eqpPlayerEmotes?.[4] ?? null,
      5: doc.eqpPlayerEmotes?.['5'] ?? doc.eqpPlayerEmotes?.[5] ?? null,
    },
    eqpVictorySpray: doc.eqpVictorySpray,
    eqpCompanion: doc.eqpCompanion,
    eqpCar: doc.eqpCar,
    eqpGlobalSkin: doc.eqpGlobalSkin,
  });

  const cfgSnapshot = (list) =>
    list
      .map((c) => ({
        carAssetId: c.carAssetId,
        skinAssetId: c.skinAssetId,
        eqpDecals: c.eqpDecals || [],
        eqpRims: c.eqpRims,
        eqpExhaustFx: c.eqpExhaustFx,
        eqpUnderglow: c.eqpUnderglow,
        eqpPlateNumber: c.eqpPlateNumber,
        eqpDriftTail: c.eqpDriftTail,
        eqpEngineSound: c.eqpEngineSound,
        eqpHornSound: c.eqpHornSound,
      }))
      .sort(
        (a, b) =>
          a.carAssetId - b.carAssetId || a.skinAssetId - b.skinAssetId,
      );

  const garageEqp = (g) => ({
    eqpCharacter: g.equipped_character,
    eqpAvatar: g.equipped_avatar,
    eqpAvatarFrame: g.equipped_avatarFrame,
    eqpNameFrame: g.equipped_nameFrame,
    eqpTitle: g.equipped_title,
    eqpPlayerEmotes: g.equipped_playerEmotes,
    eqpVictorySpray: g.equipped_victorySpray,
    eqpCompanion: g.equipped_companion,
    eqpCar: g.equipped_car,
    eqpGlobalSkin: g.equipped_globalSkin,
  });

  async function runCase(name, payload, { expectStatus = 200, expectFail = false } = {}) {
    await req('/inventory/user', { token });
    const derivedBefore = await redisExists(derivedKey);
    const beforeInv = await readInv();
    const beforeCfgs = await readCfgs();
    const expected = expectStatus === 200 && !expectFail
      ? expectedAfter(payload, beforeInv, beforeCfgs)
      : null;

    const patch = await req('/inventory/user/update', {
      method: 'PATCH',
      token,
      body: payload,
    });

    if (expectStatus !== 200) {
      record(name, patch.status === expectStatus, `status ${patch.status}`);
      invDoc = await readInv();
      cfgDocs = await readCfgs();
      const skinParent = parentBySkin.get(invDoc.eqpGlobalSkin);
      if (skinParent !== invDoc.eqpCar && skinsByCar.get(invDoc.eqpCar)?.length) {
        await req('/inventory/user/update', {
          method: 'PATCH',
          token,
          body: {
            equipped_car: invDoc.eqpCar,
            equipped_globalSkin: skinsByCar.get(invDoc.eqpCar)[0],
          },
        });
        invDoc = await readInv();
        cfgDocs = await readCfgs();
      }
      return patch;
    }
    if (patch.status !== 200) {
      record(name, false, `PATCH ${patch.status} ${JSON.stringify(patch.body)}`);
      invDoc = await readInv();
      cfgDocs = await readCfgs();
      return patch;
    }

    const afterInv = await readInv();
    const afterCfgs = await readCfgs();
    const derivedAfter = await redisExists(derivedKey);
    const mongoCacheRaw = await redisGet(mongoKey);
    const idCacheRaw = await redisGet(idKey);
    const carCacheRaw = await redisGet(carUserKey);

    const empty = Object.keys(payload).length === 0;
    const shouldInvalidate = !empty;
    const dbInvOk = same(eqpSnapshot(afterInv), eqpSnapshot(expected.nextInv));

    const changedCfgKeys = expected.carUpdates.map((u) => {
      const skin = u.loadout.eqpCarSkins ?? expected.nextInv.eqpGlobalSkin;
      return `${u.carAssetId}:${skin}`;
    });
    let dbCfgOk = true;
    let cfgDetail = '';
    for (const key of changedCfgKeys) {
      const [carAssetId, skinAssetId] = key.split(':').map(Number);
      const want = expected.nextCfgs.find(
        (c) => c.carAssetId === carAssetId && c.skinAssetId === skinAssetId,
      );
      const got = currentCfg(carAssetId, skinAssetId, afterCfgs);
      if (!got || !want) {
        dbCfgOk = false;
        cfgDetail = `missing config ${key}`;
        break;
      }
      const pick = (c) => ({
        eqpDecals: c.eqpDecals || [],
        eqpRims: c.eqpRims,
        eqpExhaustFx: c.eqpExhaustFx,
        eqpUnderglow: c.eqpUnderglow,
        eqpPlateNumber: c.eqpPlateNumber,
        eqpDriftTail: c.eqpDriftTail,
        eqpEngineSound: c.eqpEngineSound,
        eqpHornSound: c.eqpHornSound,
      });
      if (!same(pick(got), pick(want))) {
        dbCfgOk = false;
        cfgDetail = `${key} got ${JSON.stringify(pick(got))} want ${JSON.stringify(pick(want))}`;
        break;
      }
    }

    const redisDerivedOk = shouldInvalidate ? derivedAfter === false : true;
    let redisCanonOk = true;
    let redisCanonDetail = '';
    if (expected.inventoryWritten) {
      if (!mongoCacheRaw || !idCacheRaw) {
        redisCanonOk = false;
        redisCanonDetail = `missing canonical keys mongo=${!!mongoCacheRaw} id=${!!idCacheRaw}`;
      } else {
        const cached = JSON.parse(mongoCacheRaw);
        if (!same(eqpSnapshot(cached), eqpSnapshot(afterInv))) {
          redisCanonOk = false;
          redisCanonDetail = 'canonical mongo cache != db';
        }
      }
    }

    let redisCarOk = true;
    if (expected.carUpdates.length) {
      if (!carCacheRaw) {
        redisCarOk = false;
      } else {
        const cachedCfgs = JSON.parse(carCacheRaw);
        for (const key of changedCfgKeys) {
          const [carAssetId, skinAssetId] = key.split(':').map(Number);
          const want = currentCfg(carAssetId, skinAssetId, afterCfgs);
          const got = currentCfg(carAssetId, skinAssetId, cachedCfgs);
          const pick = (c) =>
            c && {
              eqpRims: c.eqpRims,
              eqpExhaustFx: c.eqpExhaustFx,
              eqpUnderglow: c.eqpUnderglow,
              eqpPlateNumber: c.eqpPlateNumber,
              eqpEngineSound: c.eqpEngineSound,
              eqpHornSound: c.eqpHornSound,
            };
          if (!same(pick(got), pick(want))) {
            redisCarOk = false;
            break;
          }
        }
      }
    }

    const getAfter = await req('/inventory/user', { token });
    const getOk =
      getAfter.status === 200 &&
      same(eqpSnapshot(garageEqp(getAfter.body.data)), eqpSnapshot(afterInv));

    const ok =
      dbInvOk &&
      dbCfgOk &&
      redisDerivedOk &&
      redisCanonOk &&
      redisCarOk &&
      getOk;

    const bits = [];
    if (!dbInvOk) bits.push(`dbInv ${JSON.stringify(eqpSnapshot(afterInv))} != ${JSON.stringify(eqpSnapshot(expected.nextInv))}`);
    if (!dbCfgOk) bits.push(`dbCfg ${cfgDetail}`);
    if (!redisDerivedOk) bits.push(`derived still present (before=${derivedBefore})`);
    if (!redisCanonOk) bits.push(redisCanonDetail);
    if (!redisCarOk) bits.push('car redis mismatch');
    if (!getOk) bits.push(`GET stale/mismatch ${JSON.stringify(garageEqp(getAfter.body?.data || {}))}`);

    record(name, ok, ok ? `patch ${patch.ms}ms get ${getAfter.ms}ms` : bits.join(' | '));
    if (results.length % 25 === 0) {
      const failN = results.filter((r) => r.pass === false).length;
      console.log(`  ... ${results.length} checks, ${failN} failed so far`);
    }
    invDoc = afterInv;
    cfgDocs = afterCfgs;
    return patch;
  }

  // ---------- empty + singles + pairs + triples + all ----------
  console.log('Running PATCH combinations...');
  await runCase('PATCH empty body', {});

  const topLevel = [...GLOBAL_FIELDS.map((f) => f.dto), 'car_configs'];
  let comboIndex = 0;
  const maxSize = Number(process.env.INV_TEST_MAX_SIZE || 3);
  for (const size of [1, 2, 3].filter((n) => n <= maxSize)) {
    for (const fields of subsets(topLevel, size)) {
      const payload = buildPayload(fields, comboIndex++);
      if (!payload) {
        record(`combo ${fields.join('+')}`, null, 'could not build compatible payload');
        continue;
      }
      await runCase(`combo[${fields.join('+')}]`, payload);
    }
  }
  const allPayload = buildPayload(topLevel, 99);
  await runCase('combo[ALL fields]', allPayload);

  // ---------- nested car_config slots ----------
  console.log('Running car_configs slot combinations...');
  const car = invDoc.eqpCar;
  const skin = invDoc.eqpGlobalSkin;
  const slotNames = CAR_SLOTS.filter((s) =>
    s.multi ? owned.decal.length : owned[s.own.replace('owned_', '')] || true,
  );

  const ownedBySlot = {
    eqpRims: owned.rim,
    eqpExhaustFx: owned.exhaust,
    eqpUnderglow: owned.glow,
    eqpPlateNumber: owned.plate,
    eqpEngineSound: owned.engine,
    eqpHornSound: owned.horn,
    eqpDecals: owned.decal,
  };

  const slotValue = (slot, salt) => {
    if (slot === 'eqpDecals') return decalValue(owned.decal, salt);
    const ids = ownedBySlot[slot] || [];
    return alt(ids, 0, salt);
  };

  let slotSalt = 0;
  for (const slot of Object.keys(ownedBySlot)) {
    if (slot !== 'eqpDecals' && !ownedBySlot[slot].length) {
      record(`car slot ${slot}`, null, 'no owned assets');
      continue;
    }
    if (slot === 'eqpDecals' && !owned.decal.length) {
      record('car slot eqpDecals', null, 'no owned decals');
      continue;
    }
    await runCase(`car_configs ${slot}`, {
      car_configs: [
        {
          carAssetId: car,
          eqpCarSkins: skin,
          [slot]: slotValue(slot, slotSalt++),
        },
      ],
    });
  }

  const usableSlots = Object.keys(ownedBySlot).filter((slot) =>
    slot === 'eqpDecals' ? owned.decal.length : ownedBySlot[slot].length,
  );
  for (const pair of subsets(usableSlots, 2)) {
    await runCase(`car_configs ${pair.join('+')}`, {
      car_configs: [
        {
          carAssetId: car,
          eqpCarSkins: skin,
          [pair[0]]: slotValue(pair[0], slotSalt++),
          [pair[1]]: slotValue(pair[1], slotSalt++),
        },
      ],
    });
  }

  const allSlotsPayload = { carAssetId: car, eqpCarSkins: skin };
  for (const slot of usableSlots) {
    allSlotsPayload[slot] = slotValue(slot, slotSalt++);
  }
  await runCase('car_configs ALL slots', { car_configs: [allSlotsPayload] });

  await runCase('car_configs omit carAssetId (uses currently equipped car)', {
    car_configs: [{ eqpRims: alt(owned.rim, 0, 7) }],
  });
  const otherCar = alt(owned.car, invDoc.eqpCar, 3);
  const otherSkin = pickSkinForCar(otherCar, invDoc.eqpGlobalSkin, 4);
  await runCase('car_configs resolve by eqpCarSkins', {
    car_configs: [{ eqpCarSkins: otherSkin, eqpHornSound: alt(owned.horn, 0, 2) }],
  });
  await runCase('equipped_car + omitted carAssetId (documents old-car targeting)', {
    equipped_car: otherCar,
    car_configs: [{ eqpRims: alt(owned.rim, 0, 11) }],
  });
  await runCase('equipped_globalSkin mirrors onto active car theme', {
    equipped_globalSkin: pickSkinForCar(invDoc.eqpCar, invDoc.eqpGlobalSkin, 8),
  });

  // ---------- negatives ----------
  console.log('Running negative cases...');
  await runCase('reject unowned character', { equipped_character: 999999 }, { expectStatus: 400 });
  await runCase('reject extra field', { not_a_field: 1 }, { expectStatus: 400 });
  await runCase('reject emote slot 9', { equipped_playerEmotes: { 9: owned.emote[0] } }, { expectStatus: 400 });
  await runCase(
    'reject incompatible skin on car',
    { car_configs: [{ carAssetId: 0, eqpCarSkins: 4 }] },
    { expectStatus: 400 },
  );
  await runCase(
    'reject equipped_car + car_configs without compatible skin',
    {
      equipped_car: alt(owned.car, invDoc.eqpCar, 1),
      car_configs: [{ carAssetId: alt(owned.car, invDoc.eqpCar, 1), eqpRims: alt(owned.rim, 0, 1) }],
    },
    { expectStatus: 400 },
  );

  // ---------- restore ----------
  console.log('Restoring original equipped state...');
  const restoreConfigs = await req('/inventory/user/update', {
    method: 'PATCH',
    token,
    body: {
      car_configs: baselineCfgs.map((c) => ({
        carAssetId: c.carAssetId,
        eqpCarSkins: c.skinAssetId,
        eqpDecals: c.eqpDecals,
        eqpRims: c.eqpRims,
        eqpExhaustFx: c.eqpExhaustFx,
        eqpUnderglow: c.eqpUnderglow,
        eqpPlateNumber: c.eqpPlateNumber,
        eqpDriftTail: c.eqpDriftTail,
        eqpEngineSound: c.eqpEngineSound,
        eqpHornSound: c.eqpHornSound,
      })),
    },
  });
  const restoreEquips = await req('/inventory/user/update', {
    method: 'PATCH',
    token,
    body: {
      equipped_character: baselineInv.eqpCharacter,
      equipped_avatar: baselineInv.eqpAvatar,
      equipped_avatarFrame: baselineInv.eqpAvatarFrame,
      equipped_nameFrame: baselineInv.eqpNameFrame,
      equipped_title: baselineInv.eqpTitle,
      equipped_playerEmotes: baselineInv.eqpPlayerEmotes,
      equipped_victorySpray: baselineInv.eqpVictorySpray,
      equipped_companion: baselineInv.eqpCompanion,
      equipped_car: baselineInv.eqpCar,
      equipped_globalSkin: baselineInv.eqpGlobalSkin,
    },
  });
  record(
    'restore original loadout',
    restoreConfigs.status === 200 && restoreEquips.status === 200,
    `configs ${restoreConfigs.status} equips ${restoreEquips.status}`,
  );

  // ---------- latency ----------
  console.log(`\nMeasuring GET /inventory/user x${BENCH_N} with/without Redis...`);
  const flushInventoryCaches = async () => {
    await delPattern(`playerInventoryData:${invId}`);
    await delPattern(`playerInventoryData:user:mongo:${userId}`);
    await delPattern(`playerInventoryData:user:${userId}:*`);
    await delPattern(`carConfigData:user:${userId}`);
    for (const cfg of await readCfgs()) {
      await redis.del(`carConfigData:${String(cfg._id)}`);
    }
  };

  const coldMs = [];
  const warmMs = [];
  const patchMs = [];
  for (let i = 0; i < BENCH_N; i++) {
    await flushInventoryCaches();
    const cold = await req('/inventory/user', { token });
    coldMs.push(cold.ms);
    const warm = await req('/inventory/user', { token });
    warmMs.push(warm.ms);
  }
  const patchBody = { equipped_avatar: alt(owned.avatar, 0, 1) };
  for (let i = 0; i < BENCH_N; i++) {
    patchBody.equipped_avatar = alt(owned.avatar, patchBody.equipped_avatar, i + 2);
    const patch = await req('/inventory/user/update', {
      method: 'PATCH',
      token,
      body: patchBody,
    });
    patchMs.push(patch.ms);
  }

  const restore2 = await req('/inventory/user/update', {
    method: 'PATCH',
    token,
    body: {
      equipped_avatar: baselineInv.eqpAvatar,
      equipped_character: baselineInv.eqpCharacter,
      equipped_car: baselineInv.eqpCar,
      equipped_globalSkin: baselineInv.eqpGlobalSkin,
    },
  });
  record('restore after bench', restore2.status === 200, `status ${restore2.status}`);

  await redis.quit();
  await mongo.close();

  const passed = results.filter((r) => r.pass === true).length;
  const failed = results.filter((r) => r.pass === false);
  const skipped = results.filter((r) => r.pass === null);

  console.log('\n========== INVENTORY LIVE TEST ==========');
  console.log(
    `${String('RESULT').padEnd(6)} ${String('STEP')}`,
  );
  for (const r of results) {
    const mark = r.pass === null ? 'SKIP' : r.pass ? 'PASS' : 'FAIL';
    if (r.pass === false || r.pass === null) {
      console.log(`${mark.padEnd(6)} ${r.step}${r.detail ? ' — ' + r.detail : ''}`);
    }
  }
  console.log(
    `\n${passed} passed, ${failed.length} failed, ${skipped.length} skipped, ${results.length} total`,
  );
  if (failed.length) {
    console.log('\nFAILURES:');
    for (const f of failed) console.log(` - ${f.step}: ${f.detail}`);
  }

  console.log('\n========== RESPONSE TIMES ==========');
  console.log(`GET /inventory/user WITHOUT redis (cache flushed): ${fmtStats(stats(coldMs))}`);
  console.log(`GET /inventory/user WITH redis (derived hit):      ${fmtStats(stats(warmMs))}`);
  const cold = stats(coldMs);
  const warm = stats(warmMs);
  if (cold.avg && warm.avg) {
    const saved = Math.round((1 - warm.avg / cold.avg) * 1000) / 10;
    const speedup = Math.round((cold.avg / warm.avg) * 10) / 10;
    console.log(
      `GET speedup with redis: ${speedup}x faster, ${saved}% lower avg (${cold.avg}ms -> ${warm.avg}ms)`,
    );
  }
  console.log(`PATCH /inventory/user/update:                      ${fmtStats(stats(patchMs))}`);
  console.log('====================================\n');

  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
